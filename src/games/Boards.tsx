import { Heart } from 'lucide-react';
import { C4_COLS, C4_ROWS, c4Drop, c4WinCells, tttWinLine, type GameState } from './logic';

/** Player colours, by turn order. */
export const PLAYER_COLORS = ['#1f8a63', '#f2c500', '#e11d48', '#0284c7'];
export const PLAYER_BG = ['bg-brand-500', 'bg-accent-400', 'bg-rose-600', 'bg-sky-600'];

type BoardProps = {
  g: GameState;
  /** Can the viewer make a move right now? */
  canMove: boolean;
  /** Index of the viewer in players (null: watching). */
  me: number | null;
  onMove: (move: number | string) => void;
};

export function Board(p: BoardProps) {
  switch (p.g.kind) {
    case 'tictactoe': return <TicTacToe {...p} />;
    case 'connect4': return <ConnectFour {...p} />;
    case 'dots': return <Dots {...p} />;
    case 'word': return <WordGuess {...p} />;
  }
}

// ------------------------------------------------------------------ tic-tac-toe

function Mark({ p, className = '' }: { p: number; className?: string }) {
  return p === 0 ? (
    <svg viewBox="0 0 40 40" className={className} aria-label="X">
      <path d="M10 10 30 30M30 10 10 30" stroke={PLAYER_COLORS[0]} strokeWidth="6" strokeLinecap="round" />
    </svg>
  ) : (
    <svg viewBox="0 0 40 40" className={className} aria-label="O">
      <circle cx="20" cy="20" r="11" fill="none" stroke={PLAYER_COLORS[1]} strokeWidth="6" />
    </svg>
  );
}

export function PlayerToken({ kind, p, className = 'size-4' }: { kind: string; p: number; className?: string }) {
  if (kind === 'tictactoe') return <Mark p={p} className={className} />;
  return <span className={`inline-block shrink-0 rounded-full ${PLAYER_BG[p % 4]} ${className}`} />;
}

function TicTacToe({ g, canMove, onMove }: BoardProps) {
  const win = tttWinLine(g.board);
  return (
    <div className="grid w-full max-w-60 grid-cols-3 gap-1.5 rounded-xl bg-zinc-200 p-1.5 dark:bg-zinc-700">
      {g.board.map((v, i) => (
        <button
          key={i}
          type="button"
          aria-label={`Square ${i + 1}`}
          disabled={!canMove || v >= 0}
          onClick={() => onMove(i)}
          className={`flex aspect-square items-center justify-center rounded-lg bg-white transition dark:bg-zinc-900 ${
            canMove && v < 0 ? 'hover:bg-brand-50 dark:hover:bg-brand-950' : ''
          } ${win?.includes(i) ? 'ring-3 ring-accent-400' : ''}`}
        >
          {v >= 0 && <Mark p={v} className={`size-3/4 ${g.last_move === i ? 'animate-pop' : ''}`} />}
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ four in a row

function ConnectFour({ g, canMove, onMove }: BoardProps) {
  const win = g.last_move !== null && g.status === 'finished' ? c4WinCells(g.board, g.last_move) : null;
  return (
    <div className="w-full max-w-72 rounded-xl bg-slate-700 p-1.5 shadow-inner dark:bg-slate-800">
      <div className="grid grid-cols-7 gap-1">
        {[...Array(C4_COLS).keys()].map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`Column ${c + 1}`}
            disabled={!canMove || c4Drop(g.board, c) === null}
            onClick={() => onMove(c)}
            className={`grid gap-1 rounded-md ${canMove && c4Drop(g.board, c) !== null ? 'hover:bg-white/10' : ''}`}
          >
            {[...Array(C4_ROWS).keys()].map((r) => {
              const i = r * C4_COLS + c;
              const v = g.board[i];
              return (
                <span
                  key={r}
                  className={`block aspect-square rounded-full ${v >= 0 ? PLAYER_BG[v] : 'bg-white dark:bg-zinc-900'} ${
                    win?.includes(i) ? 'ring-3 ring-white' : ''
                  } ${g.last_move === i ? 'animate-pop' : ''}`}
                />
              );
            })}
          </button>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ dots and boxes

function Dots({ g, canMove, onMove }: BoardProps) {
  const n = g.size ?? 3;
  const h = n * (n + 1);
  const cell = 100 / n;
  const pad = 6;
  const pos = (k: number) => k * cell;
  return (
    <svg viewBox={`${-pad} ${-pad} ${100 + 2 * pad} ${100 + 2 * pad}`} className="w-full max-w-64 touch-manipulation select-none">
      {g.boxes.map((owner, bx) => {
        if (owner < 0) return null;
        const r = Math.floor(bx / n), c = bx % n;
        return (
          <rect key={`b${bx}`} x={pos(c) + 1.5} y={pos(r) + 1.5} width={cell - 3} height={cell - 3} rx="2.5"
            fill={PLAYER_COLORS[owner]} opacity="0.35" />
        );
      })}
      {g.board.map((owner, i) => {
        const horizontal = i < h;
        const r = horizontal ? Math.floor(i / n) : Math.floor((i - h) / (n + 1));
        const c = horizontal ? i % n : (i - h) % (n + 1);
        const [x1, y1] = [pos(c), pos(r)];
        const [x2, y2] = horizontal ? [pos(c + 1), pos(r)] : [pos(c), pos(r + 1)];
        const taken = owner >= 0;
        return (
          <g key={i}>
            <line x1={x1} y1={y1} x2={x2} y2={y2} strokeLinecap="round"
              stroke={taken ? PLAYER_COLORS[owner] : 'currentColor'}
              strokeWidth={taken ? 3.2 : 1.2}
              className={taken ? '' : 'text-zinc-300 dark:text-zinc-600'}
              strokeDasharray={taken ? undefined : '2 3'} />
            {g.last_move === i && taken && (
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="white" strokeWidth="1" strokeLinecap="round" opacity="0.8" />
            )}
            {!taken && canMove && (
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={cell * 0.45}
                className="cursor-pointer hover:stroke-brand-500/30" onClick={() => onMove(i)}>
                <title>Draw this line</title>
              </line>
            )}
          </g>
        );
      })}
      {[...Array((n + 1) * (n + 1)).keys()].map((k) => (
        <circle key={`d${k}`} cx={pos(k % (n + 1))} cy={pos(Math.floor(k / (n + 1)))} r="2.4" className="fill-zinc-700 dark:fill-zinc-300" />
      ))}
    </svg>
  );
}


// ------------------------------------------------------------------ word guess

const KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

function WordGuess({ g, canMove, me, onMove }: BoardProps) {
  const shown = g.status === 'finished' && g.word ? g.word : g.word_mask ?? '';
  const correct = (l: string) => (g.word_mask ?? '').includes(l) || (g.word ?? '').includes(l);
  return (
    <div className="flex w-full max-w-72 flex-col items-center gap-3">
      <div className="flex gap-0.5" aria-label={`${g.max_misses - g.misses} lives left`}>
        {[...Array(g.max_misses).keys()].map((k) => (
          <Heart key={k} className={`size-4 ${k < g.max_misses - g.misses ? 'fill-rose-500 text-rose-500' : 'text-zinc-300 dark:text-zinc-600'}`} />
        ))}
      </div>
      <div className="flex flex-wrap justify-center gap-x-3 gap-y-2 text-lg font-bold">
        {shown.split(' ').map((word, wi) => (
          <span key={wi} className="flex flex-wrap justify-center gap-0.5">
            {[...word].map((ch, ci) => {
              const revealedAtEnd = g.status === 'finished' && g.word_mask?.split(' ')[wi]?.[ci] === '_';
              return (
                <span key={ci} className={`flex w-5 justify-center border-b-2 border-zinc-400 pb-0.5 ${revealedAtEnd ? 'text-rose-500' : ''}`}>
                  {ch === '_' ? '\u00a0' : ch}
                </span>
              );
            })}
          </span>
        ))}
      </div>
      {me !== 0 && g.status === 'active' && (
        <div className="grid grid-cols-7 gap-1">
          {KEYS.map((l) => {
            const used = g.guessed.includes(l);
            return (
              <button
                key={l}
                type="button"
                disabled={!canMove || used}
                onClick={() => onMove(l)}
                className={`flex size-8 items-center justify-center rounded-md text-sm font-semibold transition ${
                  used
                    ? correct(l) ? 'bg-brand-600 text-white' : 'bg-zinc-200 text-zinc-400 line-through dark:bg-zinc-800 dark:text-zinc-600'
                    : 'bg-white text-zinc-800 shadow-sm ring-1 ring-zinc-200 hover:bg-brand-50 dark:bg-zinc-900 dark:text-zinc-100 dark:ring-zinc-700 dark:hover:bg-brand-950'
                }`}
              >
                {l}
              </button>
            );
          })}
        </div>
      )}
      {me === 0 && g.status === 'active' && (
        <p className="text-center text-xs text-zinc-500">
          Your word: <b className="font-mono tracking-wider">{g.word ?? '(hidden)'}</b>. Guessed so far: {g.guessed || 'nothing yet'}
        </p>
      )}
    </div>
  );
}
