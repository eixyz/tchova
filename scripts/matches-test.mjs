// Checks "best of" matches and the game history against a LOCAL stack.
//
//   TEST_URL=http://127.0.0.1:54321 TEST_PUBLISHABLE=... TEST_SECRET=... node scripts/matches-test.mjs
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
await admin.from('invites').upsert({ code: `MT-${run}`, max_uses: 50, uses: 0 });

async function user(key) {
  const email = `${key}-${run.toLowerCase()}@example.com`;
  const { error } = await admin.auth.admin.createUser({
    email, password: 'test-password', email_confirm: true,
    user_metadata: { username: `${key}_${run.toLowerCase()}`, first_name: key, last_name: 'Test', invite_code: `MT-${run}` },
  });
  if (error) throw error;
  const c = createClient(URL_, PUB, { auth: { persistSession: false } });
  const { data, error: e2 } = await c.auth.signInWithPassword({ email, password: 'test-password' });
  if (e2) throw e2;
  return { c, id: data.user.id };
}

const [a, b, c] = await Promise.all(['ann', 'ben', 'cy'].map(user));
const dm = (await a.c.rpc('get_or_create_dm', { other_user: b.id })).data;
const move = (u, id, m) => u.c.rpc('game_move', { game: id, move: String(m) });
const match = async (id) => (await a.c.from('game_matches').select('*').eq('id', id).single()).data;
const gamesOf = async (id) => (await a.c.from('games').select('*').eq('match_id', id).order('match_no')).data;
const byId = (id) => (id === a.id ? a : b);

// First player of a tic-tac-toe game wins with 0,1,2 (other plays 3,4).
async function firstWins(g) {
  const [p1, p2] = [byId(g.players[0]), byId(g.players[1])];
  for (const [u, m] of [[p1, 0], [p2, 3], [p1, 1], [p2, 4], [p1, 2]]) {
    const r = await move(u, g.id, m); if (r.error) throw new Error(r.error.message);
  }
}
async function draw(g) {
  const [p1, p2] = [byId(g.players[0]), byId(g.players[1])];
  for (const [u, m] of [[p1, 0], [p2, 1], [p1, 2], [p2, 4], [p1, 3], [p2, 5], [p1, 7], [p2, 6], [p1, 8]]) await move(u, g.id, m);
}

await errs(a.c.rpc('create_match', { conv: dm, game_kind: 'word', opponents: [b.id], best_of: 3 }), /tic-tac-toe/, 'no matches for word games');
await errs(a.c.rpc('create_match', { conv: dm, game_kind: 'tictactoe', opponents: [b.id], best_of: 4 }), /best of 3/, 'only best of 3 or 5');
await errs(c.c.rpc('create_match', { conv: dm, game_kind: 'tictactoe', opponents: [b.id], best_of: 3 }), /./, 'outsider cannot start a match');

// ---------------------------------------------------------------- best of 3
{
  const { data: mid, error } = await a.c.rpc('create_match', { conv: dm, game_kind: 'tictactoe', opponents: [b.id], best_of: 3 });
  ok(!error && mid, 'create best of 3', error?.message);
  let m = await match(mid);
  ok(m.target === 2 && m.wins.join() === '0,0' && m.status === 'active', 'match starts 0-0, first to 2');
  let gs = await gamesOf(mid);
  ok(gs.length === 1 && gs[0].match_no === 1 && gs[0].players[0] === a.id, 'game 1 linked, Ann first');
  const { data: hidden } = await c.c.from('game_matches').select('id').eq('id', mid);
  ok(hidden.length === 0, 'outsider cannot see the match');

  await firstWins(gs[0]); // Ann wins game 1
  m = await match(mid);
  gs = await gamesOf(mid);
  ok(m.wins.join() === '1,0' && m.games_played === 1, 'win counted', JSON.stringify(m.wins));
  ok(gs.length === 2 && gs[1].match_no === 2 && gs[1].players[0] === b.id && gs[1].status === 'active', 'game 2 started, Ben first');
  const { data: card } = await a.c.from('messages').select('sender_id, body').eq('game_id', gs[1].id);
  ok(card?.length === 1 && card[0].sender_id === b.id && card[0].body.includes('game 2'), 'game 2 card posted', JSON.stringify(card));

  await draw(gs[1]); // a draw doesn't count
  m = await match(mid);
  gs = await gamesOf(mid);
  ok(m.wins.join() === '1,0' && m.games_played === 2 && gs.length === 3 && gs[2].players[0] === a.id, 'draw: no point, game 3 Ann first');

  // Ben gives up game 3: Ann reaches 2.
  await b.c.rpc('game_resign', { game: gs[2].id });
  m = await match(mid);
  gs = await gamesOf(mid);
  ok(m.status === 'finished' && m.winner === a.id && m.wins.join() === '2,0' && m.finished_at, 'Ann wins the match 2-0', JSON.stringify(m));
  ok(gs.length === 3, 'no game after the match ends');
  const { data: ms } = await a.c.rpc('match_scores', { conv: dm });
  const mine = ms.find((r) => r.user_id === a.id), his = ms.find((r) => r.user_id === b.id);
  ok(+mine.matches === 1 && +mine.match_wins === 1 && +his.match_wins === 0, 'match_scores counts it');
  const { data: res } = await a.c.from('game_results').select('*').in('game_id', gs.map((g) => g.id));
  ok(res.length === 6, 'each game still gives points', String(res.length));
  const { data: ms2 } = await c.c.rpc('match_scores', { conv: dm });
  ok(!ms2 || ms2.length === 0, 'outsider gets no match scores');
}

// ---------------------------------------------------------------- best of 3 that ends on games played
{
  const { data: mid } = await a.c.rpc('create_match', { conv: dm, game_kind: 'tictactoe', opponents: [b.id], best_of: 3 });
  for (let i = 0; i < 5; i++) {
    const gs = await gamesOf(mid);
    await draw(gs[gs.length - 1]);
  }
  const m = await match(mid);
  ok(m.status === 'finished' && m.winner === null && m.games_played === 5, 'five draws end the match as a draw', JSON.stringify(m));
  ok((await gamesOf(mid)).length === 5, 'stops after five games');
}

// ---------------------------------------------------------------- best of 5, connect4
{
  const { data: mid } = await a.c.rpc('create_match', { conv: dm, game_kind: 'connect4', opponents: [b.id], best_of: 5 });
  const m = await match(mid);
  ok(m.target === 3 && m.kind === 'connect4', 'best of 5 needs 3');
  const [g] = await gamesOf(mid);
  ok(g.board.length === 42, 'connect4 board');
  await b.c.rpc('game_resign', { game: g.id });
  const gs = await gamesOf(mid);
  ok(gs.length === 2 && gs[1].board.length === 42 && gs[1].board.every((x) => x === -1), 'next connect4 board is empty');
  ok((await match(mid)).wins.join() === '1,0', 'resign counted for the other player');
}

// ---------------------------------------------------------------- normal games still work
{
  const { data: id, error } = await a.c.rpc('create_game', { conv: dm, game_kind: 'tictactoe', opponents: [b.id] });
  ok(!error, 'single game still works');
  await b.c.rpc('game_resign', { game: id });
  const { data: g } = await a.c.from('games').select('status, match_id').eq('id', id).single();
  ok(g.status === 'finished' && g.match_id === null, 'single game has no match');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
