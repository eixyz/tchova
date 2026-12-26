import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, CircleHelp, Play, X } from 'lucide-react';
import { tr } from '../lib/i18n';
import {
  aimLine, canPlace, cueSpot, FPS, frames, group, H, HEAD_Y, left, POCKETS, R, shotVector, W,
  type Balls, type PoolState, type Result, type Vec,
} from './pool';

const COLORS = ['#ffffff', '#f2b705', '#1d4fd8', '#d92626', '#6d28d9', '#ea6a12', '#0f8a4b', '#7f1d1d', '#111111'];
const colorOf = (i: number) => COLORS[i > 8 ? i - 8 : i];
const RAIL = 62;

function draw(ctx: CanvasRenderingContext2D, scale: number, balls: Balls, extra?: () => void) {
  ctx.setTransform(scale, 0, 0, scale, RAIL * scale, RAIL * scale);
  // Rails and felt.
  ctx.fillStyle = '#5b3418';
  ctx.beginPath(); ctx.roundRect(-RAIL, -RAIL, W + 2 * RAIL, H + 2 * RAIL, 60); ctx.fill();
  ctx.fillStyle = '#0f5c42';
  ctx.fillRect(-14, -14, W + 28, H + 28);
  ctx.fillStyle = '#197d5b';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(0, HEAD_Y); ctx.lineTo(W, HEAD_Y); ctx.stroke();
  ctx.fillStyle = '#0a0f0d';
  for (const p of POCKETS) { ctx.beginPath(); ctx.arc(p.x, p.y, p.r - 6, 0, Math.PI * 2); ctx.fill(); }
  extra?.();
  balls.forEach((b, i) => { if (b) ball(ctx, i, b[0], b[1], R); });
}

function ball(ctx: CanvasRenderingContext2D, i: number, x: number, y: number, r: number) {
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,.28)';
  ctx.beginPath(); ctx.arc(x + r * 0.15, y + r * 0.2, r, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = i > 8 ? '#fff' : colorOf(i); ctx.fill(); ctx.clip();
  if (i > 8) { ctx.fillStyle = colorOf(i); ctx.fillRect(x - r, y - r * 0.58, 2 * r, r * 1.16); }
  if (i > 0) {
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, r * 0.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#111'; ctx.font = `bold ${r * 0.72}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(i), x, y + r * 0.05);
  }
  ctx.fillStyle = 'rgba(255,255,255,.45)'; ctx.beginPath(); ctx.arc(x - r * 0.4, y - r * 0.45, r * 0.18, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

/** Small picture of the table, lying on its side, for the chat card. */
export function PoolPreview({ s }: { s: PoolState }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!, ctx = c.getContext('2d')!;
    const scale = c.height / (W + 2 * RAIL);
    // Draw upright on a second canvas, then turn it.
    const t = document.createElement('canvas');
    t.width = c.height; t.height = c.width;
    draw(t.getContext('2d')!, scale, s.balls);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.translate(c.width, 0); ctx.rotate(Math.PI / 2); ctx.drawImage(t, 0, 0);
  }, [s]);
  return <canvas ref={ref} width={680} height={Math.round((680 * (W + 2 * RAIL)) / (H + 2 * RAIL))} className="block w-full" aria-hidden />;
}

/** Which balls someone still has to pot. */
export function BallsLeft({ s, player }: { s: PoolState; player: number }) {
  const g = s.groups[player];
  if (!g) return <span className="text-xs opacity-70">{tr('Open table')}</span>;
  const n = left(s, g);
  return (
    <span className="inline-flex items-center gap-1 text-xs">
      {g === 's' ? tr('Solids') : tr('Stripes')}
      <span className="flex gap-0.5" aria-label={tr('{0} left', n)}>
        {s.balls.map((b, i) => (b && i > 0 && group(i) === g
          ? <i key={i} className="block size-2.5 rounded-full border border-black/20" style={{ background: g === 's' ? colorOf(i) : `linear-gradient(#fff 22%, ${colorOf(i)} 22% 78%, #fff 78%)` }} /> : null))}
        {n === 0 && s.balls[8] && <i className="block size-2.5 rounded-full border border-white/50 bg-black" />}
      </span>
    </span>
  );
}

type Props = {
  s: PoolState;
  /** The viewer may shoot now. */
  canShoot: boolean;
  /** Index of the viewer (null: watching). */
  me: number | null;
  status: string;
  names: string[];
  turn: number | null;
  onShot: (cue: Vec, v: Vec, r: Result) => void;
  /** The balls are rolling (or not any more). */
  onBusy?: (b: boolean) => void;
};

/** The table with aiming, power and replay of the other player's shot. */
export function PoolTable({ s, canShoot, me, status, names, turn, onShot, onBusy }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.3);
  const [anim, setAnim] = useState(false);
  const [cue, setCue] = useState<Vec>(() => cueSpot(s));
  const [aim, setAim] = useState<Vec>([0, -1]);
  const [power, setPower] = useState(0.45);
  const playing = useRef<{ list: Balls[]; start: number } | null>(null);
  // Shots already shown here: a new state from the server replays the rest.
  const shown = useRef<number>(-1);
  const drag = useRef<'cue' | 'aim' | null>(null);
  const raf = useRef(0);
  // The names, groups and text change only when the balls have stopped.
  const [calm, setCalm] = useState({ s, turn, status });
  const placing = s.hand || !s.balls[0];
  const ready = canShoot && !anim;

  const play = useCallback((balls: Balls, v: Vec) => {
    const { frames: list, result } = frames(balls, v);
    playing.current = { list, start: performance.now() };
    setAnim(true);
    return result;
  }, []);

  useEffect(() => { onBusy?.(anim); }, [anim, onBusy]);

  // The table changed: put the cue ball in place, and replay a shot we have not seen.
  useEffect(() => {
    const first = shown.current < 0;
    const isNew = s.n > shown.current;
    shown.current = s.n;
    setCue(cueSpot(s));
    if (isNew && s.last && (!first || (me !== null && s.last.by !== me))) play(s.last.balls, s.last.v);
    if (s.n === 0) { playing.current = null; setAnim(false); setAim([0, -1]); }
    else if (canShoot) {
      // Start by pointing at the nearest useful ball.
      const from = cueSpot(s);
      const own = me !== null ? s.groups[me] : null;
      let best = Infinity;
      s.balls.forEach((b, i) => {
        if (!b || i === 0) return;
        const good = own ? (left(s, own) === 0 ? i === 8 : group(i) === own) : i !== 8;
        const d = Math.hypot(b[0] - from[0], b[1] - from[1]);
        if (good && d < best && d > 0) { best = d; setAim([(b[0] - from[0]) / d, (b[1] - from[1]) / d]); }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.n, s.last]);

  useEffect(() => { if (!anim && !playing.current) setCalm({ s, turn, status }); }, [anim, s, turn, status]);

  useEffect(() => {
    const el = box.current!;
    const fit = () => setScale(Math.max(0.1, Math.min(el.clientWidth / (W + 2 * RAIL), el.clientHeight / (H + 2 * RAIL))));
    fit();
    const o = new ResizeObserver(fit);
    o.observe(el);
    return () => o.disconnect();
  }, []);

  const paint = useCallback(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const w = Math.round((W + 2 * RAIL) * scale * dpr), h = Math.round((H + 2 * RAIL) * scale * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const ctx = c.getContext('2d')!;
    const p = playing.current;
    if (p) {
      const i = Math.floor(((performance.now() - p.start) / 1000) * FPS);
      if (i >= p.list.length - 1) { playing.current = null; setAnim(false); }
      draw(ctx, scale * dpr, p.list[Math.min(i, p.list.length - 1)]);
      raf.current = requestAnimationFrame(paint);
      return;
    }
    const balls = canShoot ? s.balls.map((b, i) => (i === 0 ? cue : b)) : s.balls;
    draw(ctx, scale * dpr, balls, canShoot ? () => {
      const line = aimLine(s.balls, cue, aim[0], aim[1]);
      ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 5; ctx.setLineDash([18, 12]);
      ctx.beginPath(); ctx.moveTo(cue[0], cue[1]); ctx.lineTo(line.end[0], line.end[1]); ctx.stroke(); ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(line.end[0], line.end[1], R, 0, Math.PI * 2); ctx.stroke();
      if (line.dir && line.ball !== null) {
        const b = s.balls[line.ball]!;
        ctx.strokeStyle = '#ffe100';
        ctx.beginPath(); ctx.moveTo(b[0], b[1]); ctx.lineTo(b[0] + line.dir[0] * 170, b[1] + line.dir[1] * 170); ctx.stroke();
      }
      // The cue, pulled back by the power.
      const back = R + 14 + power * 120;
      ctx.strokeStyle = '#e8c48a'; ctx.lineWidth = 15; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cue[0] - aim[0] * back, cue[1] - aim[1] * back); ctx.lineTo(cue[0] - aim[0] * (back + 520), cue[1] - aim[1] * (back + 520)); ctx.stroke();
      ctx.lineCap = 'butt';
      if (placing) { ctx.strokeStyle = '#ffe100'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(cue[0], cue[1], R + 14, 0, Math.PI * 2); ctx.stroke(); }
    } : undefined);
  }, [scale, s, cue, aim, power, canShoot, placing]);

  useEffect(() => {
    cancelAnimationFrame(raf.current);
    paint();
    return () => cancelAnimationFrame(raf.current);
  }, [paint, anim]);

  const at = (e: React.PointerEvent): Vec => {
    const r = canvas.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / scale - RAIL, (e.clientY - r.top) / scale - RAIL];
  };
  function point(e: React.PointerEvent) {
    const [x, y] = at(e);
    if (drag.current === 'cue') {
      const p: Vec = [Math.round(x), Math.round(y)];
      if (canPlace(s, p)) setCue(p);
      return;
    }
    const d = Math.hypot(x - cue[0], y - cue[1]);
    if (d > R * 1.5) setAim([(x - cue[0]) / d, (y - cue[1]) / d]);
  }
  const turnAim = (deg: number) => {
    const a = (deg * Math.PI) / 180;
    setAim(([x, y]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]);
  };
  function shoot() {
    if (!ready) return;
    const v = shotVector(aim[0], aim[1], power);
    const balls = s.balls.map((b, i) => (i === 0 ? cue : b));
    const r = play(balls, v);
    shown.current = s.n + 1; // our own shot: no replay when the server confirms it
    onShot(cue, v, r);
  }

  const small = 'flex size-10 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-zinc-700 active:scale-95 disabled:opacity-40 dark:bg-zinc-800 dark:text-zinc-200';
  return (
    <div className="flex h-full min-h-0 w-full flex-col gap-2">
      <div className="flex gap-2">
        {names.map((n, i) => (
          <div key={i} className={`min-w-0 flex-1 rounded-xl px-3 py-1.5 ${calm.turn === i ? 'bg-brand-100 text-brand-900 ring-1 ring-brand-400 dark:bg-brand-950 dark:text-brand-100' : 'bg-zinc-100 dark:bg-zinc-800'}`}>
            <span className="block truncate text-sm font-semibold">{n}</span>
            <BallsLeft s={calm.s} player={i} />
          </div>
        ))}
      </div>
      <div ref={box} className="flex min-h-0 flex-1 items-center justify-center">
        <canvas
          ref={canvas}
          style={{ width: (W + 2 * RAIL) * scale, height: (H + 2 * RAIL) * scale }}
          className={`touch-none select-none ${ready ? 'cursor-crosshair' : ''}`}
          role="img"
          aria-label={tr('Billiards table')}
          onPointerDown={(e) => {
            if (!ready) return;
            const [x, y] = at(e);
            drag.current = placing && Math.hypot(x - cue[0], y - cue[1]) < 75 ? 'cue' : 'aim';
            e.currentTarget.setPointerCapture(e.pointerId);
            point(e);
          }}
          onPointerMove={(e) => { if (drag.current && ready) point(e); }}
          onPointerUp={() => { drag.current = null; }}
          onPointerCancel={() => { drag.current = null; }}
        />
      </div>
      <p className="min-h-10 px-1 text-center text-sm font-medium" aria-live="polite">
        {anim ? '' : calm.status}
        {ready && <span className="block text-xs font-normal text-zinc-500">
          {placing ? tr('Drag the white ball to place it, then drag anywhere to aim.') : tr('Drag on the table to aim.')}
        </span>}
      </p>
      {me !== null && turn !== null && (
        <div className="flex items-center gap-2">
          <button className={small} disabled={!ready} onClick={() => turnAim(-0.5)} aria-label={tr('Aim a little left')}><ChevronLeft className="size-5" /></button>
          <button className={small} disabled={!ready} onClick={() => turnAim(0.5)} aria-label={tr('Aim a little right')}><ChevronRight className="size-5" /></button>
          <label className="flex min-w-0 flex-1 flex-col text-xs text-zinc-500">
            {tr('Power')}
            <input type="range" min={0} max={100} value={Math.round(power * 100)} disabled={!ready} onChange={(e) => setPower(+e.target.value / 100)} className="w-full accent-orange-500" />
          </label>
          <button className="btn-primary h-11 shrink-0 rounded-full px-5" disabled={!ready} onClick={shoot}><Play className="size-4 fill-current" />{tr('Shoot')}</button>
        </div>
      )}
    </div>
  );
}

/** The table on the whole screen, for games in a chat. */
export function PoolScreen({ onClose, onHelp, title, ...p }: Props & { onClose: () => void; onHelp: () => void; title: string }) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A dialog on top (help) closes first.
      if (e.key === 'Escape' && document.querySelectorAll('[role="dialog"]').length <= 1) close.current();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, []);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={title}
      className="fixed inset-0 z-30 flex justify-center bg-white pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <div className="flex h-full w-full max-w-xl flex-col px-3 pb-3">
        <div className="flex items-center gap-1 py-2">
          <button className="icon-btn" onClick={onClose} aria-label={tr('Close')}><X className="size-5" /></button>
          <h2 className="flex-1 text-base font-semibold">{title}</h2>
          <button className="icon-btn" onClick={onHelp} aria-label={tr('How to play')} title={tr('How to play')}><CircleHelp className="size-5" /></button>
        </div>
        <div className="min-h-0 flex-1"><PoolTable {...p} /></div>
      </div>
    </div>,
    document.body,
  );
}
