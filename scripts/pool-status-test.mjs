// Billiards, word hints, status and profile privacy, against a LOCAL stack.
//
//   TEST_URL=http://127.0.0.1:54321 TEST_DB=postgresql://... TEST_PUBLISHABLE=... TEST_SECRET=... \
//     node --experimental-strip-types scripts/pool-status-test.mjs
//
// Creates throwaway users; never point it at production.
import { createClient } from '@supabase/supabase-js';
import postgres from 'postgres';
import { applyShot, poolAi, rack, simulate } from '../src/games/pool.ts';

const { TEST_URL: URL_, TEST_DB: DB, TEST_PUBLISHABLE: PUB, TEST_SECRET: SECRET } = process.env;
if (!URL_ || !/^http:\/\/(127\.0\.0\.1|localhost)/.test(URL_) || !/@127\.0\.0\.1:/.test(DB ?? '')) throw new Error('Set TEST_URL and TEST_DB to a local stack');
const sql = postgres(DB);
const admin = createClient(URL_, SECRET, { auth: { persistSession: false } });
let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) pass++; else { fail++; console.log(`✗ ${name} ${extra}`); } };
const errs = async (p, re, name) => { const { error } = await p; ok(error && re.test(error.message), name, error ? `(${error.message})` : '(no error)'); };

const run = Math.random().toString(36).slice(2, 7).toUpperCase();
await admin.from('invites').upsert({ code: `PS-${run}`, max_uses: 50, uses: 0 });
async function user(key) {
  const email = `${key}-${run.toLowerCase()}@example.com`;
  const { error } = await admin.auth.admin.createUser({
    email, password: 'test-password', email_confirm: true,
    user_metadata: { username: `${key}_${run.toLowerCase()}`, first_name: key, last_name: 'Test', invite_code: `PS-${run}` },
  });
  if (error) throw error;
  const c = createClient(URL_, PUB, { auth: { persistSession: false } });
  const { data, error: e2 } = await c.auth.signInWithPassword({ email, password: 'test-password' });
  if (e2) throw e2;
  return { c, id: data.user.id };
}
const [a, b, x] = await Promise.all(['ann', 'ben', 'xi'].map(user));
const dm = (await a.c.rpc('get_or_create_dm', { other_user: b.id })).data;

// ------------------------------------------------------------ billiards
const norm = (o) => JSON.stringify([o.balls, o.groups, o.hand, o.n, o.foul, o.potted, o.last?.v, o.last?.by, o.last?.balls]);
const get = async (id) => (await a.c.from('games').select('*').eq('id', id).single()).data;
const { data: g0, error: ge } = await a.c.rpc('create_game', { conv: dm, game_kind: 'pool', opponents: [b.id] });
ok(!ge, 'create billiards', ge?.message);
let g = await get(g0);
ok(norm(g.pool) === norm(rack()), 'server and app rack are the same');
const send = (u, id, cue, v, r) => u.c.rpc('pool_shot', { game: id, shot: { v, cue, balls: r.balls, first: r.first } });
const good = simulate(rack().balls, [0, -4000]);
await errs(send(b, g0, [500, 1500], [0, -4000], good), /not your turn/, 'only on your turn');
await errs(send(x, g0, [500, 1500], [0, -4000], good), /not found/i, 'outsider cannot shoot');
await errs(send(a, g0, [500, 1500], [0, -9000], good), /Invalid shot/, 'speed limit');
await errs(send(a, g0, [500, 900], [0, -4000], good), /white ball/, 'break from behind the line');
await errs(send(a, g0, [500, 1500], [0, -4000], { ...good, balls: good.balls.slice(1) }), /Invalid shot/, '16 balls needed');
await errs(send(a, g0, [500, 1500], [0, -4000], { first: null, balls: good.balls.map((q, i) => (i === 8 ? null : q)) }), /Invalid shot/, 'potting without a hit');
await errs(a.c.rpc('game_move', { game: g0, move: '3' }), /Invalid move/, 'board moves do not work on billiards');
await errs(a.c.rpc('game_move_board', { game: g0, move: '3' }), /permission|not find/i, 'inner move function is closed');

let shots = 0, games = 0, same = true;
const seen = { foul: 0, groups: 0, hand: 0 };
for (const level of ['hard', 'medium', 'easy']) {
  const id = games === 0 ? g0 : (await a.c.rpc('create_game', { conv: dm, game_kind: 'pool', opponents: [b.id] })).data;
  let s = rack(), turn = 0, winner = null;
  while (winner === null && shots < 400) {
    const u = turn === 0 ? a : b;
    const m = poolAi(s, turn, level);
    const r = simulate(s.balls.map((q, i) => (i === 0 ? m.cue : q)), m.v);
    const { error } = await send(u, id, m.cue, m.v, r);
    if (error) { ok(false, `shot ${shots} accepted`, error.message); break; }
    const o = applyShot(s, turn, m.cue, m.v, r);
    s = o.state; turn = o.turn; winner = o.winner; shots++;
    if (s.foul) seen.foul++; if (s.groups[0]) seen.groups++;
    const srv = await get(id);
    const w = srv.status === 'finished' ? srv.players.indexOf(srv.winners[0]) : null;
    if (norm(srv.pool) !== norm(s) || srv.turn !== turn || w !== winner) {
      same = false; console.log('  differs at', shots, norm(srv.pool), norm(s), srv.turn, turn, w, winner); break;
    }
  }
  ok(winner !== null, `${level}: game ends`);
  games++;
}
ok(same, 'server and app agree on every shot');
ok(seen.foul > 0 && seen.groups > 0, 'fouls and groups happened', JSON.stringify(seen));
const scores = (await a.c.rpc('game_scores', { conv: dm })).data;
ok(scores.filter((r) => r.kind === 'pool').reduce((n, r) => n + +r.points, 0) === 9, '3 points per win');
const { data: mId, error: me } = await a.c.rpc('create_match', { conv: dm, game_kind: 'pool', opponents: [b.id], best_of: 3 });
ok(!me && mId, 'billiards match', me?.message);
const mg = (await a.c.from('games').select('*').eq('match_id', mId)).data[0];
await b.c.rpc('game_resign', { game: mg.id });
const next = (await a.c.from('games').select('*').eq('match_id', mId).eq('match_no', 2).single()).data;
ok(next?.pool?.n === 0 && next.players[0] === b.id, 'next game of a match has a fresh rack');

// ------------------------------------------------------------ word hint (and old clients without it)
const { data: w1 } = await a.c.rpc('create_game', { conv: dm, game_kind: 'word', opponents: [b.id], secret_word: 'Maputo', word_hint: ' A city ' });
ok((await get(w1)).hint === 'A city', 'hint saved');
const { data: w2, error: we } = await a.c.rpc('create_game', { conv: dm, game_kind: 'word', opponents: [b.id], secret_word: 'Beira', grid: null });
ok(!we && (await get(w2)).word_mask === '_____', 'older app version still starts a word game', we?.message);
ok(!(await b.c.rpc('game_move', { game: w2, move: 'B' })).error, 'letter guess works through the new entry');

// ------------------------------------------------------------ status
const post = (u, row) => u.c.from('statuses').insert(row);
const see = async (u) => (await u.c.from('statuses').select('id, user_id, body')).data;
ok(!(await post(a, { body: 'Hello', bg: 2 })).error, 'post a status');
// a sent game cards to b, so b sees a. b has not written to a yet.
ok((await see(b)).length === 1, 'friend sees it');
ok((await see(x)).length === 0, 'someone without a chat does not');
await x.c.rpc('get_or_create_dm', { other_user: a.id });
ok((await see(x)).length === 0, 'opening a chat is not enough');
await a.c.from('messages').insert({ conversation_id: (await x.c.rpc('get_or_create_dm', { other_user: a.id })).data, body: 'hi' });
ok((await see(x)).length === 1, 'after the owner writes, it is');
const st = (await see(a))[0].id;
await errs(post(a, { body: 'x', user_id: b.id }), /permission/, 'cannot post as someone else');
await errs(post(a, { body: 'x', expires_at: '2099-01-01' }), /permission/, 'cannot choose the expiry');
await errs(post(a, { body: ' ' }), /check/, 'no empty status');
await errs(post(a, { photo_path: `${b.id}/p.webp` }), /Invalid photo/, 'photo must be your own');
ok(!(await b.c.rpc('view_status', { status: st })).error, 'view');
ok(!(await b.c.rpc('view_status', { status: st, reaction: '❤️' })).error, 'react');
await b.c.rpc('view_status', { status: st });
const views = (await a.c.from('status_views').select('*').eq('status_id', st)).data;
ok(views.length === 1 && views[0].emoji === '❤️', 'owner sees viewer and emoji');
await x.c.rpc('view_status', { status: st });
ok((await b.c.from('status_views').select('*').eq('status_id', st)).data.length === 1, 'viewers do not see other viewers');
const img = new Blob([new Uint8Array(64)], { type: 'image/webp' });
const path = `${a.id}/${crypto.randomUUID()}.webp`;
ok(!(await a.c.storage.from('statuses').upload(path, img)).error, 'upload photo');
ok((await b.c.storage.from('statuses').upload(`${a.id}/z.webp`, img)).error, 'not into another folder');
ok((await b.c.storage.from('statuses').download(path)).error, 'photo without a status is private');
await post(a, { photo_path: path, body: 'caption' });
ok(!(await b.c.storage.from('statuses').download(path)).error, 'friend opens the photo');
await a.c.rpc('block_user', { target: b.id });
ok((await see(b)).length === 0 && !!(await b.c.storage.from('statuses').download(path)).error, 'blocked: gone');
await errs(b.c.rpc('view_status', { status: st }), /gone/, 'blocked: cannot view');
await a.c.rpc('unblock_user', { target: b.id });
await sql`update public.statuses set expires_at = now() - interval '1 minute' where id = ${st}`;
ok((await see(b)).length === 1 && (await see(a)).length === 1, 'expired status disappears for everyone');
await sql`update storage.objects set created_at = now() - interval '26 hours' where name = ${path}`;
ok((await admin.rpc('expired_status_files')).data.some((r) => r.name === path), 'old photo is listed for deletion');
ok((await a.c.rpc('expired_status_files')).error, 'only the server can list them');
const anon = createClient(URL_, PUB, { auth: { persistSession: false } });
ok((await anon.from('statuses').select('*')).error, 'signed out: nothing');
ok(!(await a.c.from('statuses').delete().eq('user_id', a.id)).error && (await see(a)).length === 0, 'delete your own');

// ------------------------------------------------------------ profile
const upd = (u, row) => u.c.from('profiles').update(row).eq('id', u.id);
ok(!(await upd(a, { bio: '  Hi there ', lang: 'pt' })).error, 'save bio and language');
const prof = async () => (await b.c.from('profiles').select('*').eq('id', a.id).single()).data;
ok((await prof()).bio === 'Hi there', 'bio trimmed');
await errs(upd(a, { bio: 'x'.repeat(141) }), /check/, 'bio at most 140');
await errs(upd(a, { role: 'admin' }), /permission/, 'still cannot become admin');
await a.c.rpc('heartbeat');
await upd(a, { hide_last_seen: true });
await a.c.rpc('heartbeat');
const p = await prof();
ok(p.last_seen_at === p.created_at, 'hidden last seen is not stored');
await upd(a, { hide_last_seen: false }); await a.c.rpc('heartbeat');
ok((await prof()).last_seen_at !== p.created_at, 'and comes back');
const [t] = await sql`select public.push_tr('Ann · Four in a row', 'pt') a, public.push_tr('Your turn 🎮', 'pt') b, public.push_tr('Your turn 🎮', 'en') c, public.push_lang(${a.id}) d`;
ok(t.a === 'Ann · Quatro em linha' && t.b === 'É a tua vez 🎮' && t.c === 'Your turn 🎮' && t.d === 'pt', 'notifications in Portuguese', JSON.stringify(t));

console.log(`${pass} passed, ${fail} failed (${shots} billiard shots compared)`);
await sql.end();
process.exit(fail ? 1 : 0);
