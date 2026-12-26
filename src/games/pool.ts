// Billiards (8-ball): ball physics and rules. No React here.
//
// The physics use only + - * / and Math.sqrt, which give the same result on
// every device, and each shot starts from whole-number positions and a
// whole-number speed. So the other player's phone replays exactly what the
// shooter saw. The rules at the bottom mirror pool_shot() in the database.

export type Vec = [number, number];
export type Balls = (Vec | null)[];
export type PoolState = {
  balls: Balls;
  groups: (null | 's' | 't')[];
  hand: boolean;
  n: number;
  foul: null | 'scratch' | 'none' | 'wrong';
  potted: number[];
  last: { balls: Balls; v: Vec; by: number } | null;
};

export const W = 1000, H = 2000, R = 26;
export const MAX_SPEED = 7000, MIN_SPEED = 250;
export const HEAD_Y = 1500; // the break is played from below this line
const STEPS = 500; // per second
const DT = 1 / STEPS, FRICTION = 300, CUSHION = 0.8, BOUNCE = 0.96;

export const POCKETS: { x: number; y: number; r: number }[] = [
  { x: 4, y: 4, r: 58 }, { x: W - 4, y: 4, r: 58 },
  { x: -14, y: H / 2, r: 54 }, { x: W + 14, y: H / 2, r: 54 },
  { x: 4, y: H - 4, r: 58 }, { x: W - 4, y: H - 4, r: 58 },
];
const FRAME_STEPS = 8;
/** Pictures per second in frames(). */
export const FPS = STEPS / FRAME_STEPS;
const MOUTH = 16; // near a pocket the cushion is open

export const group = (i: number): 's' | 't' | '8' => (i === 8 ? '8' : i < 8 ? 's' : 't');

export function rack(): PoolState {
  const order = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 6, 13, 14, 7, 15];
  const balls: Balls = Array(16).fill(null);
  balls[0] = [500, 1500];
  let k = 0;
  for (let row = 0; row < 5; row++) for (let j = 0; j <= row; j++) balls[order[k++]] = [500 + (2 * j - row) * 27, 500 - 47 * row];
  return { balls, groups: [null, null], hand: true, n: 0, foul: null, potted: [], last: null };
}

export type Result = { balls: Balls; first: number | null; hits: number };

/** Runs one shot. onFrame gets the positions about 60 times per second of play. */
export function simulate(start: Balls, v: Vec, onFrame?: (b: Balls) => void): Result {
  const x = new Float64Array(16), y = new Float64Array(16), vx = new Float64Array(16), vy = new Float64Array(16);
  const on: boolean[] = [];
  for (let i = 0; i < 16; i++) { const b = start[i]; on[i] = !!b; if (b) { x[i] = b[0]; y[i] = b[1]; } }
  vx[0] = v[0]; vy[0] = v[1];
  let first: number | null = null, hits = 0;
  const snapshot = (): Balls => on.map((o, i) => (o ? [x[i], y[i]] : null));

  for (let step = 0; step < STEPS * 30; step++) {
    let moving = false;
    for (let i = 0; i < 16; i++) {
      if (!on[i] || (vx[i] === 0 && vy[i] === 0)) continue;
      const s = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i]);
      const s2 = s - FRICTION * DT;
      if (s2 <= 0) { vx[i] = 0; vy[i] = 0; continue; }
      moving = true;
      vx[i] = (vx[i] * s2) / s; vy[i] = (vy[i] * s2) / s;
      x[i] += vx[i] * DT; y[i] += vy[i] * DT;

      let open = false;
      for (const p of POCKETS) {
        const dx = x[i] - p.x, dy = y[i] - p.y, d2 = dx * dx + dy * dy;
        if (d2 < p.r * p.r) { on[i] = false; vx[i] = 0; vy[i] = 0; break; }
        if (d2 < (p.r + MOUTH) * (p.r + MOUTH)) open = true;
      }
      if (!on[i]) continue;
      if (x[i] < 0 || x[i] > W || y[i] < 0 || y[i] > H) { on[i] = false; vx[i] = 0; vy[i] = 0; continue; }
      if (!open) {
        if (x[i] < R && vx[i] < 0) { x[i] = R; vx[i] = -vx[i] * CUSHION; }
        else if (x[i] > W - R && vx[i] > 0) { x[i] = W - R; vx[i] = -vx[i] * CUSHION; }
        if (y[i] < R && vy[i] < 0) { y[i] = R; vy[i] = -vy[i] * CUSHION; }
        else if (y[i] > H - R && vy[i] > 0) { y[i] = H - R; vy[i] = -vy[i] * CUSHION; }
      }
    }
    for (let i = 0; i < 16; i++) {
      if (!on[i]) continue;
      for (let j = i + 1; j < 16; j++) {
        if (!on[j]) continue;
        const dx = x[j] - x[i], dy = y[j] - y[i], d2 = dx * dx + dy * dy;
        if (d2 >= 4 * R * R || d2 === 0) continue;
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
        const push = (2 * R - d) / 2;
        x[i] -= nx * push; y[i] -= ny * push; x[j] += nx * push; y[j] += ny * push;
        const rel = (vx[i] - vx[j]) * nx + (vy[i] - vy[j]) * ny;
        if (rel <= 0) continue;
        if (i === 0 && first === null) first = j;
        hits++;
        const imp = (rel * (1 + BOUNCE)) / 2;
        vx[i] -= imp * nx; vy[i] -= imp * ny; vx[j] += imp * nx; vy[j] += imp * ny;
        moving = true;
      }
    }
    if (onFrame && step % FRAME_STEPS === 0) onFrame(snapshot());
    if (!moving) break;
  }
  const clamp = (n: number, max: number) => Math.min(max, Math.max(0, Math.round(n)));
  return { balls: on.map((o, i) => (o ? [clamp(x[i], W), clamp(y[i], H)] : null)), first, hits };
}

export function frames(start: Balls, v: Vec): { frames: Balls[]; result: Result } {
  const out: Balls[] = [];
  const result = simulate(start, v, (b) => out.push(b));
  out.push(result.balls);
  return { frames: out, result };
}

/** Whole-number speed for a direction and power 0–1. */
export function shotVector(dx: number, dy: number, power: number): Vec {
  const d = Math.sqrt(dx * dx + dy * dy) || 1;
  const p = Math.min(1, Math.max(0, power));
  const s = MIN_SPEED + (MAX_SPEED - MIN_SPEED) * p * p; // squared: more control over soft shots
  return [Math.round((dx / d) * s), Math.round((dy / d) * s)];
}

/** Can the cue ball be placed at p? */
export function canPlace(s: PoolState, p: Vec): boolean {
  if (p[0] < R || p[0] > W - R || p[1] < R || p[1] > H - R || (s.n === 0 && p[1] < HEAD_Y)) return false;
  if (POCKETS.some((k) => Math.hypot(p[0] - k.x, p[1] - k.y) < k.r + 4)) return false;
  return s.balls.every((b, i) => i === 0 || !b || Math.hypot(b[0] - p[0], b[1] - p[1]) >= 2 * R + 1);
}

/** Where the cue ball starts: where it is, or a free spot after a scratch. */
export function cueSpot(s: PoolState): Vec {
  if (s.balls[0]) return s.balls[0];
  for (const y of [1500, 1400, 1600, 1300, 1700, 1200, 1800, 1000]) for (const x of [500, 400, 600, 300, 700, 200, 800]) {
    if (canPlace(s, [x, y])) return [x, y];
  }
  return [500, 1500];
}

/** What the aim line shows: where the cue ball first touches something. */
export function aimLine(balls: Balls, cue: Vec, dx: number, dy: number): { end: Vec; ball: number | null; dir: Vec | null } {
  const d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
  let best = Infinity, ball: number | null = null;
  balls.forEach((b, i) => {
    if (!b || i === 0) return;
    const rx = b[0] - cue[0], ry = b[1] - cue[1];
    const along = rx * ux + ry * uy;
    if (along <= 0) return;
    const off2 = rx * rx + ry * ry - along * along;
    if (off2 >= 4 * R * R) return;
    const t = along - Math.sqrt(4 * R * R - off2);
    if (t < best) { best = t; ball = i; }
  });
  let wall = Infinity;
  if (ux > 0) wall = Math.min(wall, (W - R - cue[0]) / ux); else if (ux < 0) wall = Math.min(wall, (R - cue[0]) / ux);
  if (uy > 0) wall = Math.min(wall, (H - R - cue[1]) / uy); else if (uy < 0) wall = Math.min(wall, (R - cue[1]) / uy);
  if (wall < best) { best = Math.max(0, wall); ball = null; }
  best = Math.max(0, best);
  const end: Vec = [cue[0] + ux * best, cue[1] + uy * best];
  if (ball === null) return { end, ball, dir: null };
  const b = balls[ball]!;
  return { end, ball, dir: [(b[0] - end[0]) / (2 * R), (b[1] - end[1]) / (2 * R)] };
}

// ------------------------------------------------------------------ rules (same as pool_shot)

export const left = (s: PoolState, g: 's' | 't') => s.balls.filter((b, i) => b && i > 0 && group(i) === g).length;

export function applyShot(s: PoolState, me: number, cue: Vec, v: Vec, r: Result): { state: PoolState; turn: number; winner: number | null } {
  const before: Balls = s.balls.map((b, i) => (i === 0 ? cue : b));
  const potted = before.map((b, i) => (b && !r.balls[i] && i > 0 ? i : -1)).filter((i) => i > 0);
  const own0 = s.groups[me];
  const ownLeft = own0 ? left(s, own0) : 0;
  const onEight = own0 !== null && ownLeft === 0;
  const foul: PoolState['foul'] = !r.balls[0] ? 'scratch'
    : r.first === null ? 'none'
    : r.first === 8 && s.n > 0 && !onEight ? 'wrong'
    : r.first !== 8 && own0 && group(r.first) !== own0 ? 'wrong' : null;
  const sIn = potted.filter((i) => i < 8).length, tIn = potted.filter((i) => i > 8).length;
  const eight = potted.includes(8);
  let groups = s.groups, own = own0;
  if (!foul && !own && s.n > 0 && (sIn > 0) !== (tIn > 0) && !eight) {
    own = sIn > 0 ? 's' : 't';
    groups = (own === 's') === (me === 0) ? ['s', 't'] : ['t', 's'];
  }
  const cont = !foul && (own === 's' ? sIn > 0 : own === 't' ? tIn > 0 : sIn + tIn > 0);
  return {
    state: { balls: r.balls, groups, hand: !!foul, n: s.n + 1, foul, potted, last: { balls: before, v, by: me } },
    turn: cont || eight ? me : 1 - me,
    winner: eight ? (!foul && (s.n === 0 || onEight) ? me : 1 - me) : null,
  };
}

// ------------------------------------------------------------------ computer

/** Tries aimed shots at its own balls in the simulator and takes the best one, with some shake. */
export function poolAi(s: PoolState, me: number, level: 'easy' | 'medium' | 'hard'): { cue: Vec; v: Vec } {
  let cue = cueSpot(s);
  if (s.n === 0) return { cue, v: shotVector((Math.random() - 0.5) * 0.04, -1, 0.92 + Math.random() * 0.08) };
  const own = s.groups[me];
  const targets = s.balls.map((b, i) => (b && i > 0 ? i : -1)).filter((i) => i > 0
    && (own ? (left(s, own) === 0 ? i === 8 : group(i) === own) : i !== 8));
  const spots: Vec[] = [cue];
  if (s.hand) for (let k = 0; k < 40 && spots.length < 6; k++) {
    const p: Vec = [Math.round(60 + Math.random() * 880), Math.round(60 + Math.random() * 1880)];
    if (canPlace(s, p)) spots.push(p);
  }
  // Rank the possible pots by eye first, then simulate only the most promising.
  const ideas: { c: Vec; dx: number; dy: number; cut: number; easy: number }[] = [];
  for (const c of spots) for (const t of targets) {
    const b = s.balls[t]!;
    for (const p of POCKETS) {
      const pd = Math.hypot(p.x - b[0], p.y - b[1]) || 1;
      const gx = b[0] - ((p.x - b[0]) / pd) * 2 * R, gy = b[1] - ((p.y - b[1]) / pd) * 2 * R;
      const dx = gx - c[0], dy = gy - c[1], dd = Math.hypot(dx, dy) || 1;
      const cut = (dx * (p.x - b[0]) + dy * (p.y - b[1])) / (dd * pd);
      if (cut < 0.15) continue; // too thin, or from behind
      const clear = aimLine(s.balls, c, dx, dy).ball === t && aimLine(s.balls.map((q, i) => (i === t ? null : q)), b, p.x - b[0], p.y - b[1]).ball === null;
      ideas.push({ c, dx, dy, cut, easy: cut * 2 - (dd + pd) / 2000 + (clear ? 3 : 0) });
    }
  }
  ideas.sort((a, b) => b.easy - a.easy);
  let best = { score: -Infinity, cue, dx: 0, dy: -1, power: 0.4 };
  for (const { c, dx, dy, cut } of ideas.slice(0, 12)) for (const power of [0.35, 0.55]) {
    const balls = s.balls.map((q, i) => (i === 0 ? c : q));
    const v = shotVector(dx, dy, power);
    const out = applyShot({ ...s, balls }, me, c, v, simulate(balls, v));
    const score = (out.winner === me ? 1000 : out.winner !== null ? -1000 : 0) + (out.state.foul ? -100 : 0)
      + (out.turn === me ? 50 : 0) + out.state.potted.length + cut * 5;
    if (score > best.score) best = { score, cue: c, dx, dy, power };
  }
  if (best.score === -Infinity && targets.length) {
    const b = s.balls[targets[0]]!;
    best = { ...best, dx: b[0] - cue[0], dy: b[1] - cue[1] };
  }
  cue = best.cue;
  const shake = { easy: 0.09, medium: 0.03, hard: 0.006 }[level];
  const a = Math.atan2(best.dy, best.dx) + (Math.random() - 0.5) * 2 * shake;
  return { cue, v: shotVector(Math.cos(a), Math.sin(a), best.power) };
}
