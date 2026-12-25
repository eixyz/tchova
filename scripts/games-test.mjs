// Checks games, scores, blocking and reports against a LOCAL stack.
//
//   TEST_URL=http://127.0.0.1:54321 TEST_PUBLISHABLE=... TEST_SECRET=... node scripts/games-test.mjs
//
// Creates throwaway users; never point it at production.
import { createClient } from '@supabase/supabase-js';

const URL_ = process.env.TEST_URL;
const PUB = process.env.TEST_PUBLISHABLE;
const SECRET = process.env.TEST_SECRET;
if (!URL_ || !/^http:\/\/(127\.0\.0\.1|localhost)/.test(URL_)) throw new Error('Set TEST_URL to a local stack');

const admin = createClient(URL_, SECRET, { auth: { persistSession: false } });
let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => {
  if (cond) pass++; else { fail++; console.log(`✗ ${name} ${extra}`); }
};
const errs = async (p, re, name) => {
  const { error } = await p;
  ok(error && re.test(error.message), name, error ? `(${error.message})` : '(no error)');
};

const run = Math.random().toString(36).slice(2, 7).toUpperCase();
await admin.from('invites').upsert({ code: `GT-${run}`, max_uses: 50, uses: 0 });

async function user(key) {
  const email = `${key}-${run.toLowerCase()}@example.com`;
  const { error } = await admin.auth.admin.createUser({
    email, password: 'test-password', email_confirm: true,
    user_metadata: { username: `${key}_${run.toLowerCase()}`, first_name: key, last_name: 'Test', invite_code: `GT-${run}` },
  });
  if (error) throw error;
  const c = createClient(URL_, PUB, { auth: { persistSession: false } });
  const { data, error: e2 } = await c.auth.signInWithPassword({ email, password: 'test-password' });
  if (e2) throw e2;
  return { c, id: data.user.id };
}

const [a, b, c, d] = await Promise.all(['ann', 'ben', 'cy', 'dee'].map(user));
const dm = (await a.c.rpc('get_or_create_dm', { other_user: b.id })).data;
const grp = (await a.c.rpc('create_group', { group_title: 'Test group', member_ids: [b.id, c.id] })).data;
const game = async (u, id) => (await u.c.from('games').select('*').eq('id', id).single()).data;
const move = (u, id, m) => u.c.rpc('game_move', { game: id, move: String(m) });
const create = (u, conv, kind, opp, extra = {}) => u.c.rpc('create_game', { conv, game_kind: kind, opponents: opp, ...extra });

// ---------------------------------------------------------------- tic-tac-toe
{
  const { data: id, error } = await create(a, dm, 'tictactoe', [b.id]);
  ok(!error && id, 'create tic-tac-toe', error?.message);
  const { data: card } = await a.c.from('messages').select('*').eq('game_id', id);
  ok(card?.length === 1 && card[0].body.includes('Tic-tac-toe'), 'game card message');
  await errs(move(b, id, 0), /not your turn/, 'move out of turn refused');
  for (const [u, m] of [[a, 0], [b, 3], [a, 1], [b, 4]]) { const r = await move(u, id, m); ok(!r.error, `ttt move ${m}`, r.error?.message); }
  await errs(move(a, id, 3), /taken/, 'taken square refused');
  await move(a, id, 2);
  const g = await game(a, id);
  ok(g.status === 'finished' && g.winners[0] === a.id && g.ended === 'win', 'ttt win detected');
  await errs(move(b, id, 5), /over/, 'no moves after the end');
  const { data: res } = await a.c.from('game_results').select('*').eq('game_id', id);
  ok(res.length === 2 && res.find((r) => r.user_id === a.id).points === 3 && res.find((r) => r.user_id === b.id).points === 0, 'results written');
  const { data: hidden } = await c.c.from('games').select('id').eq('id', id);
  ok(hidden.length === 0, 'outsider cannot see the game');
  await errs(c.c.rpc('game_move', { game: id, move: '0' }), /not found/, 'outsider cannot move');

  const { data: d2 } = await create(a, dm, 'tictactoe', [b.id]);
  for (const [u, m] of [[a, 0], [b, 1], [a, 2], [b, 4], [a, 3], [b, 5], [a, 7], [b, 6], [a, 8]]) await move(u, d2, m);
  const g2 = await game(a, d2);
  ok(g2.status === 'finished' && g2.ended === 'draw', 'ttt draw detected', JSON.stringify(g2.board));
  const { data: r2 } = await a.c.from('game_results').select('points').eq('game_id', d2);
  ok(r2.every((r) => r.points === 1), 'draw gives 1 point each');
}

// ---------------------------------------------------------------- four in a row
{
  const { data: id } = await create(a, dm, 'connect4', [b.id]);
  for (const [u, m] of [[a, 0], [b, 1], [a, 0], [b, 1], [a, 0], [b, 1]]) await move(u, id, m);
  ok((await game(a, id)).status === 'active', 'c4 not over at 3 in a column');
  await move(a, id, 0);
  const g = await game(a, id);
  ok(g.status === 'finished' && g.winners[0] === a.id, 'c4 vertical win');

  const { data: id2 } = await create(b, dm, 'connect4', [a.id]); // b starts
  const seq = [[b, 0], [a, 1], [b, 1], [a, 2], [b, 3], [a, 2], [b, 2], [a, 3], [b, 6], [a, 3]];
  for (const [u, m] of seq) { const r = await move(u, id2, m); ok(!r.error, `c4 move ${m}`, r.error?.message); }
  ok((await game(a, id2)).status === 'active', 'c4 still going before the diagonal');
  await move(b, id2, 3);
  const g2 = await game(a, id2);
  ok(g2.status === 'finished' && g2.winners[0] === b.id, 'c4 diagonal win', JSON.stringify(g2.board));

  const { data: id3 } = await create(a, dm, 'connect4', [b.id]);
  for (let k = 0; k < 6; k++) await move(k % 2 ? b : a, id3, 5);
  await errs(move(a, id3, 5), /full/, 'full column refused');
  await errs(move(a, id3, 7), /Invalid column/, 'bad column refused');
}

// ---------------------------------------------------------------- dots and boxes (3 players, 2x2)
{
  await errs(create(a, dm, 'dots', [b.id, c.id]), /must be in this chat/, 'players must be members');
  const { data: id, error } = await create(a, grp, 'dots', [b.id, c.id], { grid: 2 });
  ok(!error, 'create dots', error?.message);
  const us = { [a.id]: a, [b.id]: b, [c.id]: c };
  for (let line = 0; line < 12; line++) {
    const g = await game(a, id);
    if (g.status !== 'active') break;
    const who = us[g.players[g.turn]];
    const r = await move(who, id, line);
    ok(!r.error, `dots line ${line}`, r.error?.message);
  }
  const g = await game(a, id);
  ok(g.status === 'finished', 'dots finished');
  ok(g.scores.reduce((x, y) => x + y, 0) === 4 && g.boxes.every((x) => x >= 0), 'all boxes owned', JSON.stringify(g));
  const { data: res } = await a.c.from('game_results').select('*').eq('game_id', id);
  ok(res.length === 3, 'dots results for 3 players');
}

// ---------------------------------------------------------------- word guess
{
  await errs(create(a, grp, 'word', [b.id, c.id], { secret_word: 'x1' }), /3 to 30 letters/, 'bad word refused');
  const { data: id, error } = await create(a, grp, 'word', [b.id, c.id], { secret_word: ' Maçã  verde ' });
  ok(!error, 'create word', error?.message);
  let g = await game(b, id);
  ok(g.word === null && g.word_mask === '____ _____', 'word hidden, mask shown', g.word_mask);
  const { data: sec } = await b.c.from('game_secrets').select('*');
  ok(sec.length === 0, 'secret not readable');
  await errs(move(a, id, 'A'), /cannot guess/, 'chooser cannot guess');
  ok((await a.c.rpc('game_my_word', { game: id })).data === 'MACA VERDE', 'chooser can see the word');
  ok((await b.c.rpc('game_my_word', { game: id })).data === null, 'guesser cannot see the word');
  await move(b, id, 'a');
  g = await game(b, id);
  ok(g.word_mask === '_A_A _____', 'correct letter revealed', g.word_mask);
  await errs(move(c, id, 'A'), /already/, 'repeat letter refused');
  await move(c, id, 'Z');
  ok((await game(b, id)).misses === 1, 'miss counted');
  for (const l of ['M', 'C', 'V', 'E', 'R', 'D']) await move(l === 'C' ? c : b, id, l);
  g = await game(b, id);
  ok(g.status === 'finished' && g.word === 'MACA VERDE' && g.winners.length === 2, 'guessers win, word revealed', JSON.stringify([g.status, g.word, g.winners]));

  const { data: id2 } = await create(a, grp, 'word', [b.id], { secret_word: 'sol' });
  for (const l of ['A', 'B', 'C', 'D', 'E', 'F']) await move(b, id2, l);
  const g2 = await game(b, id2);
  ok(g2.status === 'finished' && g2.winners[0] === a.id && g2.word === 'SOL', 'chooser wins after 6 misses');
}

// ---------------------------------------------------------------- resign + scoreboard
{
  const { data: id } = await create(a, dm, 'tictactoe', [b.id]);
  ok(!(await b.c.rpc('game_resign', { game: id })).error, 'resign');
  const g = await game(a, id);
  ok(g.status === 'finished' && g.ended === 'resign' && g.winners[0] === a.id && g.resigned_by === b.id, 'resign gives the win to the other');
  const { data: scores } = await a.c.rpc('game_scores', { conv: dm });
  const ttt = scores.find((s) => s.user_id === a.id && s.kind === 'tictactoe');
  ok(ttt && Number(ttt.wins) === 2 && Number(ttt.draws) === 1 && Number(ttt.points) === 7, 'scoreboard adds up', JSON.stringify(ttt));
  const { data: none } = await c.c.rpc('game_scores', { conv: dm });
  ok(none.length === 0, 'outsider gets no scores');
}

// ---------------------------------------------------------------- forging and suspension
{
  const { data: other } = await a.c.from('games').select('id').eq('conversation_id', dm).limit(1).single();
  await errs(a.c.from('messages').insert({ conversation_id: dm, body: 'fake', game_id: other.id }), /Invalid game card/, 'cannot forge a game card');
  await errs(a.c.from('games').insert({ conversation_id: dm, kind: 'tictactoe', players: [a.id, b.id] }), /row-level security|permission/, 'no direct game insert');
  const { data: g } = await a.c.from('games').select('id').eq('conversation_id', dm).eq('status', 'finished').limit(1).single();
  const up = await a.c.from('games').update({ winners: [a.id] }).eq('id', g.id).select();
  ok(!up.error ? up.data.length === 0 : true, 'no direct game update');
}

// ---------------------------------------------------------------- blocking
{
  ok(!(await b.c.rpc('block_user', { target: a.id })).error, 'block');
  await errs(a.c.from('messages').insert({ conversation_id: dm, body: 'hi' }), /blocked/, 'blocked person cannot send in DM');
  await errs(b.c.from('messages').insert({ conversation_id: dm, body: 'hi' }), /blocked/, 'blocker cannot send in DM either');
  await errs(create(a, dm, 'tictactoe', [b.id]), /blocked/, 'no games with a blocked person');
  const gm = await a.c.from('messages').insert({ conversation_id: grp, body: 'group still works' });
  ok(!gm.error, 'group messages still allowed', gm.error?.message);
  const { data: mine } = await b.c.from('blocks').select('*');
  const { data: theirs } = await a.c.from('blocks').select('*');
  ok(mine.length === 1 && theirs.length === 0, 'only the blocker sees the block');
  ok(!(await b.c.rpc('unblock_user', { target: a.id })).error, 'unblock');
  const again = await a.c.from('messages').insert({ conversation_id: dm, body: 'hi again' });
  ok(!again.error, 'can send after unblock', again.error?.message);
}

// ---------------------------------------------------------------- reports
{
  const { data: msg } = await a.c.from('messages').insert({ conversation_id: grp, body: 'rude words' }).select('id').single();
  ok(!(await c.c.rpc('report_content', { target: null, msg: msg.id, report_reason: 'harassment', report_details: 'not nice' })).error, 'report a message');
  const { data: dmMsg } = await a.c.from('messages').select('id').eq('conversation_id', dm).limit(1).single();
  await errs(c.c.rpc('report_content', { target: null, msg: dmMsg.id, report_reason: 'spam' }), /not found/, 'cannot report a message you cannot see');
  ok(!(await c.c.rpc('report_content', { target: a.id, msg: null, report_reason: 'spam' })).error, 'report a person');
  await errs(c.c.rpc('report_content', { target: c.id, msg: null, report_reason: 'spam' }), /yourself/, 'cannot report yourself');
  await errs(c.c.rpc('report_content', { target: a.id, msg: null, report_reason: 'bad' }), /check constraint/, 'reason must be known');
  const { data: direct } = await c.c.from('reports').select('*');
  ok(direct.length === 0, 'reports not readable directly');
  await errs(c.c.rpc('admin_reports', {}), /Admins only/, 'only admins list reports');
  await admin.from('profiles').update({ role: 'admin' }).eq('id', d.id);
  const { data: list } = await d.c.rpc('admin_reports', {});
  const mineList = list.filter((r) => r.reported_id === a.id);
  ok(mineList.length === 2 && mineList.some((r) => r.message_body === 'rude words'), 'admin sees reports with message text');
  ok(!(await d.c.rpc('admin_resolve_report', { report: mineList[0].id, note: 'talked to them' })).error, 'resolve report');
  const { data: open } = await d.c.rpc('admin_reports', {});
  ok(open.filter((r) => r.reported_id === a.id).length === 1, 'resolved report leaves the open list');
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
