// Game rules on the device. The server checks every move in chat games
// (supabase/migrations/20261226130000_games.sql); this copy draws the boards,
// and runs the games against the computer, which never touch the server.

import { rack, type PoolState } from './pool';

export type GameKind = 'tictactoe' | 'connect4' | 'dots' | 'word' | 'pool';

export const GAMES: { kind: GameKind; title: string; emoji: string; players: string; blurb: string }[] = [
  { kind: 'tictactoe', title: 'Tic-tac-toe', emoji: '❌', players: '2 players', blurb: 'Three in a row wins.' },
  { kind: 'pool', title: 'Billiards', emoji: '🎱', players: '2 players', blurb: 'Pot your balls, then the 8.' },
  { kind: 'connect4', title: 'Four in a row', emoji: '🟡', players: '2 players', blurb: 'Drop discs, connect four.' },
  { kind: 'dots', title: 'Dots and boxes', emoji: '🔲', players: '2–4 players', blurb: 'Close a box, play again.' },
  { kind: 'word', title: 'Word guess', emoji: '🔤', players: '2+ players', blurb: 'Hide a word, friends find the letters.' },
];

export const gameTitle = (k: string) => GAMES.find((g) => g.kind === k)?.title ?? 'Game';

/** The shape shared by chat games (rows of public.games) and local games. */
export type GameState = {
  kind: GameKind;
  players: string[];
  turn: number;
  status: 'active' | 'finished';
  ended: 'win' | 'draw' | 'resign' | null;
  winners: string[];
  board: number[];
  boxes: number[];
  scores: number[];
  size: number | null;
  word_mask: string | null;
  word: string | null;
  guessed: string;
  misses: number;
  max_misses: number;
  last_move: number | null;
  hint?: string | null;
  pool?: PoolState | null;
};

// ------------------------------------------------------------------ tic-tac-toe

const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

export function tttWinLine(b: number[]): number[] | null {
  for (const l of LINES) if (b[l[0]] >= 0 && b[l[0]] === b[l[1]] && b[l[1]] === b[l[2]]) return l;
  return null;
}

/** Best move for player p (perfect play, with a little randomness among equals). */
export function tttAi(b: number[], p: number, level: Level): number {
  const free = b.map((v, i) => (v < 0 ? i : -1)).filter((i) => i >= 0);
  if (level === 'easy' && Math.random() < 0.6) return pick(free);
  const score = (board: number[], who: number, depth: number): number => {
    const w = tttWinLine(board);
    if (w) return board[w[0]] === p ? 10 - depth : depth - 10;
    if (!board.includes(-1)) return 0;
    const scores = board.flatMap((v, i) => {
      if (v >= 0) return [];
      board[i] = who;
      const s = score(board, 1 - who, depth + 1);
      board[i] = -1;
      return [s];
    });
    return who === p ? Math.max(...scores) : Math.min(...scores);
  };
  const rated = free.map((i) => {
    const copy = [...b];
    copy[i] = p;
    return { i, s: score(copy, 1 - p, 1) };
  });
  const best = Math.max(...rated.map((r) => r.s));
  // "Medium" sometimes misses the best move.
  if (level === 'medium' && Math.random() < 0.25) return pick(free);
  return pick(rated.filter((r) => r.s === best).map((r) => r.i));
}

// ------------------------------------------------------------------ four in a row

export const C4_ROWS = 6;
export const C4_COLS = 7;

export function c4Drop(b: number[], col: number): number | null {
  for (let r = C4_ROWS - 1; r >= 0; r--) if (b[r * C4_COLS + col] < 0) return r * C4_COLS + col;
  return null;
}

/** The winning cells through cell i, if any. */
export function c4WinCells(b: number[], i: number): number[] | null {
  const p = b[i];
  if (p < 0) return null;
  const r0 = Math.floor(i / C4_COLS), c0 = i % C4_COLS;
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const cells = [i];
    for (const s of [1, -1]) {
      let r = r0 + dr * s, c = c0 + dc * s;
      while (r >= 0 && r < C4_ROWS && c >= 0 && c < C4_COLS && b[r * C4_COLS + c] === p) {
        cells.push(r * C4_COLS + c);
        r += dr * s; c += dc * s;
      }
    }
    if (cells.length >= 4) return cells;
  }
  return null;
}

export function c4AnyWin(b: number[]): number[] | null {
  for (let i = 0; i < b.length; i++) {
    const w = c4WinCells(b, i);
    if (w) return w;
  }
  return null;
}

function c4Heuristic(b: number[], p: number): number {
  let s = 0;
  const windows: number[][] = [];
  for (let r = 0; r < C4_ROWS; r++) for (let c = 0; c < C4_COLS; c++) {
    for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
      const w = [0, 1, 2, 3].map((k) => [r + dr * k, c + dc * k]);
      if (w.every(([rr, cc]) => rr >= 0 && rr < C4_ROWS && cc >= 0 && cc < C4_COLS)) windows.push(w.map(([rr, cc]) => rr * C4_COLS + cc));
    }
  }
  for (const w of windows) {
    const mine = w.filter((i) => b[i] === p).length;
    const theirs = w.filter((i) => b[i] === 1 - p).length;
    if (mine && theirs) continue;
    s += [0, 1, 4, 16, 1000][mine] - [0, 1, 5, 20, 1000][theirs];
  }
  for (let r = 0; r < C4_ROWS; r++) if (b[r * C4_COLS + 3] === p) s += 3; // the centre is worth more
  return s;
}

export function c4Ai(b: number[], p: number, level: Level): number {
  const cols = [...Array(C4_COLS).keys()].filter((c) => c4Drop(b, c) !== null);
  if (level === 'easy' && Math.random() < 0.5) return pick(cols);
  const depth = level === 'hard' ? 5 : level === 'medium' ? 3 : 1;
  const search = (board: number[], who: number, d: number, alpha: number, beta: number): number => {
    const w = c4AnyWin(board);
    if (w) return board[w[0]] === p ? 100000 + d : -100000 - d;
    if (d === 0 || !board.includes(-1)) return c4Heuristic(board, p);
    let best = who === p ? -Infinity : Infinity;
    for (const c of [3, 2, 4, 1, 5, 0, 6]) {
      const i = c4Drop(board, c);
      if (i === null) continue;
      board[i] = who;
      const s = search(board, 1 - who, d - 1, alpha, beta);
      board[i] = -1;
      if (who === p) { best = Math.max(best, s); alpha = Math.max(alpha, s); }
      else { best = Math.min(best, s); beta = Math.min(beta, s); }
      if (beta <= alpha) break;
    }
    return best;
  };
  const rated = cols.map((c) => {
    const copy = [...b];
    copy[c4Drop(copy, c)!] = p;
    return { c, s: search(copy, 1 - p, depth, -Infinity, Infinity) };
  });
  const best = Math.max(...rated.map((r) => r.s));
  return pick(rated.filter((r) => r.s === best).map((r) => r.c));
}

// ------------------------------------------------------------------ dots and boxes

export const dotsLineCount = (n: number) => 2 * n * (n + 1);

/** The four line indexes around box (r, c). */
export function boxLines(n: number, r: number, c: number): [number, number, number, number] {
  const h = n * (n + 1);
  return [r * n + c, (r + 1) * n + c, h + r * (n + 1) + c, h + r * (n + 1) + c + 1];
}

/** Boxes (indexes) that line i borders. */
export function lineBoxes(n: number, i: number): number[] {
  const h = n * (n + 1);
  const out: [number, number][] = [];
  if (i < h) {
    const r = Math.floor(i / n), c = i % n;
    out.push([r, c], [r - 1, c]);
  } else {
    const r = Math.floor((i - h) / (n + 1)), c = (i - h) % (n + 1);
    out.push([r, c], [r, c - 1]);
  }
  return out.filter(([r, c]) => r >= 0 && r < n && c >= 0 && c < n).map(([r, c]) => r * n + c);
}

/** Apply a line for player p; returns the boxes it closed. */
export function dotsApply(g: Pick<GameState, 'board' | 'boxes' | 'scores' | 'size'>, i: number, p: number): number[] {
  const n = g.size!;
  g.board[i] = p;
  const closed: number[] = [];
  for (const bx of lineBoxes(n, i)) {
    const [r, c] = [Math.floor(bx / n), bx % n];
    if (g.boxes[bx] < 0 && boxLines(n, r, c).every((l) => g.board[l] >= 0)) {
      g.boxes[bx] = p;
      g.scores[p] += 1;
      closed.push(bx);
    }
  }
  return closed;
}

export function dotsAi(g: GameState, level: Level): number {
  const n = g.size!;
  const free = g.board.map((v, i) => (v < 0 ? i : -1)).filter((i) => i >= 0);
  if (level === 'easy' && Math.random() < 0.5) return pick(free);
  const sidesTaken = (bx: number) => boxLines(n, Math.floor(bx / n), bx % n).filter((l) => g.board[l] >= 0).length;
  // 1. Close a box when possible.
  const closing = free.filter((i) => lineBoxes(n, i).some((bx) => sidesTaken(bx) === 3));
  if (closing.length) return pick(closing);
  // 2. Avoid giving the opponent a third side.
  const safe = free.filter((i) => lineBoxes(n, i).every((bx) => sidesTaken(bx) < 2));
  if (safe.length) return pick(safe);
  // 3. Give away as little as possible.
  if (level === 'hard') {
    const cost = (i: number) => {
      const copy = { board: [...g.board], boxes: [...g.boxes], scores: [...g.scores], size: n };
      copy.board[i] = 0;
      let given = 0;
      // Greedy chain count for the opponent.
      for (let more = true; more;) {
        more = false;
        for (let l = 0; l < copy.board.length; l++) {
          if (copy.board[l] >= 0) continue;
          if (lineBoxes(n, l).some((bx) => copy.boxes[bx] < 0 && boxLines(n, Math.floor(bx / n), bx % n).filter((x) => copy.board[x] >= 0).length === 3)) {
            given += dotsApply(copy, l, 1).length;
            more = true;
          }
        }
      }
      return given;
    };
    const rated = free.map((i) => ({ i, c: cost(i) }));
    const min = Math.min(...rated.map((r) => r.c));
    return pick(rated.filter((r) => r.c === min).map((r) => r.i));
  }
  return pick(free);
}

// ------------------------------------------------------------------ word guess

export function cleanWord(w: string) {
  return w.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim().replace(/\s+/g, ' ');
}

export const validWord = (w: string) => /^[A-Z]+( [A-Z]+)*$/.test(w) && w.replace(/ /g, '').length >= 3 && w.length <= 30;

export const maskWord = (w: string, guessed: string) =>
  [...w].map((ch) => (ch === ' ' ? ' ' : guessed.includes(ch) ? ch : '_')).join('');

/** Words the computer picks from, with the hint it gives (no accents needed). */
export const COMPUTER_WORDS: Record<'en' | 'pt', [hint: string, words: string[]][]> = {
  pt: [
    ['Cidade de Moçambique', ['MAPUTO', 'BEIRA', 'NAMPULA', 'CHIMOIO', 'TETE', 'QUELIMANE', 'INHAMBANE', 'PEMBA', 'LICHINGA', 'XAI XAI', 'NACALA']],
    ['Comida', ['MATAPA', 'CAJU', 'MANGA', 'COCO', 'MANDIOCA', 'PIRI PIRI', 'BANANA', 'ABACAXI', 'PAPAIA', 'AMENDOIM', 'CAMARAO', 'XIMA']],
    ['Animal', ['ELEFANTE', 'GIRAFA', 'LEAO', 'CROCODILO', 'HIPOPOTAMO', 'MACACO', 'TARTARUGA', 'GALINHA', 'CABRITO', 'FLAMINGO']],
    ['Escola', ['MATEMATICA', 'PROFESSOR', 'CADERNO', 'LAPIS', 'BIBLIOTECA', 'GEOGRAFIA', 'EXAME', 'HISTORIA']],
    ['Música e festa', ['MARRABENTA', 'GUITARRA', 'TIMBILA', 'DANCA', 'CAPULANA', 'CASAMENTO', 'ANIVERSARIO']],
    ['Natureza', ['OCEANO', 'PRAIA', 'CHUVA', 'ESTRELA', 'MONTANHA', 'FLORESTA', 'EMBONDEIRO', 'TROVOADA']],
    ['Desporto', ['FUTEBOL', 'BASQUETEBOL', 'NATACAO', 'ATLETISMO', 'BICICLETA', 'BALIZA']],
  ],
  en: [
    ['Animal', ['ELEPHANT', 'GIRAFFE', 'CROCODILE', 'MONKEY', 'TURTLE', 'CHICKEN', 'FLAMINGO', 'DOLPHIN', 'LEOPARD']],
    ['Food', ['BANANA', 'PINEAPPLE', 'COCONUT', 'CASHEW', 'PANCAKE', 'CHOCOLATE', 'SANDWICH', 'PEANUT']],
    ['School', ['TEACHER', 'NOTEBOOK', 'LIBRARY', 'GEOGRAPHY', 'PENCIL', 'HISTORY', 'HOMEWORK']],
    ['Nature', ['MOUNTAIN', 'RIVER', 'SUNSHINE', 'THUNDER', 'FOREST', 'ISLAND', 'RAINBOW']],
    ['Around the house', ['KITCHEN', 'GARDEN', 'WINDOW', 'BLANKET', 'MIRROR', 'BATHROOM']],
    ['Sport', ['FOOTBALL', 'BASKETBALL', 'SWIMMING', 'BICYCLE', 'MARATHON', 'GOALKEEPER']],
    ['Country', ['MOZAMBIQUE', 'PORTUGAL', 'BRAZIL', 'ANGOLA', 'GERMANY', 'SOUTH AFRICA', 'JAPAN']],
  ],
};

// ------------------------------------------------------------------ shared

export type Level = 'easy' | 'medium' | 'hard';

export function pick<T>(xs: T[]): T {
  return xs[Math.floor(Math.random() * xs.length)];
}

export function newLocalGame(kind: GameKind, players: string[], opts: { size?: number; word?: string; hint?: string } = {}): GameState {
  const n = opts.size ?? 3;
  const word = opts.word ? cleanWord(opts.word) : null;
  return {
    kind, players, turn: 0, status: 'active', ended: null, winners: [],
    board: kind === 'tictactoe' ? Array(9).fill(-1) : kind === 'connect4' ? Array(42).fill(-1) : kind === 'dots' ? Array(dotsLineCount(n)).fill(-1) : [],
    boxes: kind === 'dots' ? Array(n * n).fill(-1) : [],
    scores: kind === 'dots' ? players.map(() => 0) : [],
    size: kind === 'dots' ? n : null,
    word_mask: word ? maskWord(word, '') : null,
    word, guessed: '', misses: 0, max_misses: 6, last_move: null,
    hint: opts.hint ?? null, pool: kind === 'pool' ? rack() : null,
  };
}

/**
 * Apply a move to a local game (same rules as the server). Returns the new
 * state, or null if the move is not allowed.
 */
export function applyLocal(g0: GameState, move: number | string, by: number): GameState | null {
  if (g0.status !== 'active' || g0.kind === 'pool') return null; // billiards: applyShot
  const g: GameState = { ...g0, board: [...g0.board], boxes: [...g0.boxes], scores: [...g0.scores] };
  const finish = (winners: number[], tie = false) => {
    g.status = 'finished';
    g.ended = tie ? 'draw' : 'win';
    g.winners = winners.map((i) => g.players[i]);
  };
  if (g.kind === 'word') {
    const l = String(move).toUpperCase();
    if (by === 0 || !/^[A-Z]$/.test(l) || g.guessed.includes(l) || !g.word) return null;
    g.guessed += l;
    if (g.word.includes(l)) g.word_mask = maskWord(g.word, g.guessed);
    else g.misses += 1;
    g.last_move = l.charCodeAt(0);
    if (!g.word_mask!.includes('_')) finish(g.players.slice(1).map((_, i) => i + 1));
    else if (g.misses >= g.max_misses) finish([0]);
    return g;
  }
  if (by !== g.turn) return null;
  const i = Number(move);
  let again = false;
  if (g.kind === 'tictactoe') {
    if (!(i >= 0 && i < 9) || g.board[i] >= 0) return null;
    g.board[i] = by;
    g.last_move = i;
    if (tttWinLine(g.board)) finish([by]);
    else if (!g.board.includes(-1)) finish([0, 1], true);
  } else if (g.kind === 'connect4') {
    const cell = c4Drop(g.board, i);
    if (cell === null) return null;
    g.board[cell] = by;
    g.last_move = cell;
    if (c4WinCells(g.board, cell)) finish([by]);
    else if (!g.board.includes(-1)) finish([0, 1], true);
  } else {
    if (!(i >= 0 && i < g.board.length) || g.board[i] >= 0) return null;
    again = dotsApply(g, i, by).length > 0;
    g.last_move = i;
    if (!g.boxes.includes(-1)) {
      const best = Math.max(...g.scores);
      const top = g.scores.map((s, k) => (s === best ? k : -1)).filter((k) => k >= 0);
      finish(top, top.length > 1);
    }
  }
  if (g.status === 'active' && !again) g.turn = (g.turn + 1) % g.players.length;
  return g;
}
