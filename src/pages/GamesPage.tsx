import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, Bot, RotateCcw } from 'lucide-react';
import { Board, PlayerToken } from '../games/Boards';
import {
  applyLocal, c4Ai, COMPUTER_WORDS, dotsAi, GAMES, newLocalGame, pick, tttAi,
  type GameKind, type GameState, type Level,
} from '../games/logic';

// Games against the computer run on this device only. The tally is kept in
// localStorage, separate from the chat scoreboards.

type Tally = Record<string, { w: number; d: number; l: number }>;
const TALLY_KEY = 'vs-computer';
const readTally = (): Tally => { try { return JSON.parse(localStorage.getItem(TALLY_KEY) ?? '{}'); } catch { return {}; } };

const ME = 'me', CPU = 'cpu';

function startGame(kind: GameKind, round: number, size: number): GameState {
  if (kind === 'word') return newLocalGame('word', [CPU, ME], { word: pick(COMPUTER_WORDS) });
  // Take turns going first.
  const players = round % 2 === 0 ? [ME, CPU] : [CPU, ME];
  return newLocalGame(kind, players, { size });
}

function cpuMove(g: GameState, level: Level): number | string {
  const p = g.players.indexOf(CPU);
  if (g.kind === 'tictactoe') return tttAi(g.board, p, level);
  if (g.kind === 'connect4') return c4Ai(g.board, p, level);
  return dotsAi(g, level);
}

export function GamesPage() {
  const [kind, setKind] = useState<GameKind | null>(null);
  const [level, setLevel] = useState<Level>(() => (localStorage.getItem('vs-computer-level') as Level) || 'medium');
  const [size, setSize] = useState(3);
  const [round, setRound] = useState(0);
  const [g, setG] = useState<GameState | null>(null);
  const [tally, setTally] = useState<Tally>(readTally);

  useEffect(() => { localStorage.setItem('vs-computer-level', level); }, [level]);

  function open(k: GameKind) {
    setKind(k);
    setRound(0);
    setG(startGame(k, 0, size));
  }

  function again() {
    if (!kind) return;
    setRound(round + 1);
    setG(startGame(kind, round + 1, size));
  }

  function record(next: GameState) {
    if (next.status !== 'finished' || !kind) return;
    const t = { ...tally, [kind]: { ...(tally[kind] ?? { w: 0, d: 0, l: 0 }) } };
    if (next.ended === 'draw') t[kind].d++;
    else if (next.winners.includes(ME)) t[kind].w++;
    else t[kind].l++;
    setTally(t);
    localStorage.setItem(TALLY_KEY, JSON.stringify(t));
  }

  // The computer plays when it is its turn, after a short pause.
  useEffect(() => {
    if (!g || g.status !== 'active' || g.kind === 'word' || g.players[g.turn] !== CPU) return;
    const t = setTimeout(() => {
      const next = applyLocal(g, cpuMove(g, level), g.turn);
      if (next) { setG(next); record(next); }
    }, g.kind === 'dots' ? 450 : 550);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g, level]);

  function play(m: number | string) {
    if (!g) return;
    const next = applyLocal(g, m, g.players.indexOf(ME));
    if (next) { setG(next); record(next); }
  }

  const info = kind ? GAMES.find((x) => x.kind === kind)! : null;
  const meIdx = g ? g.players.indexOf(ME) : -1;
  const myTurn = !!g && g.status === 'active' && (g.kind === 'word' || g.players[g.turn] === ME);
  let status = '';
  if (g) {
    if (g.status === 'active') status = g.kind === 'word' ? 'Guess a letter' : myTurn ? 'Your turn' : 'Computer is thinking…';
    else if (g.ended === 'draw') status = 'It’s a draw';
    else status = g.winners.includes(ME) ? (g.kind === 'word' ? 'You found it! 🎉' : 'You won! 🎉') : 'The computer won';
  }

  return (
    <div className="scroll-thin h-full flex-1 overflow-y-auto">
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-zinc-200 bg-white/90 px-2 py-3 backdrop-blur md:px-6 dark:border-zinc-800 dark:bg-zinc-950/90">
        {kind ? (
          <button className="icon-btn" onClick={() => { setKind(null); setG(null); }} aria-label="All games"><ArrowLeft className="size-5" /></button>
        ) : (
          <Link to="/" className="icon-btn md:hidden" aria-label="Back to chats"><ArrowLeft className="size-5" /></Link>
        )}
        <h2 className="flex-1 text-lg font-semibold">{info ? `${info.emoji} ${info.title}` : 'Games'}</h2>
        <Bot className="mr-2 size-5 text-zinc-400" />
      </header>

      <div className="mx-auto max-w-md px-4 py-6">
        {!kind ? (
          <>
            <p className="mb-4 text-sm text-zinc-600 dark:text-zinc-400">
              Practise against the computer. To play with friends, open a chat and tap 🎮 next to the message box.
            </p>
            <LevelPicker level={level} setLevel={setLevel} />
            <div className="mt-4 grid grid-cols-2 gap-3">
              {GAMES.map((x) => {
                const t = tally[x.kind];
                return (
                  <button
                    key={x.kind}
                    onClick={() => open(x.kind)}
                    className="flex flex-col items-start gap-1 rounded-2xl border border-zinc-200 p-4 text-left transition hover:border-brand-500 hover:bg-brand-50 dark:border-zinc-800 dark:hover:bg-brand-950"
                  >
                    <span className="text-3xl">{x.emoji}</span>
                    <span className="font-semibold">{x.title}</span>
                    <span className="text-xs text-zinc-500">{x.blurb}</span>
                    {t && <span className="mt-1 text-xs font-medium text-brand-700 dark:text-brand-400">{t.w} won · {t.d} drawn · {t.l} lost</span>}
                  </button>
                );
              })}
            </div>
          </>
        ) : g && (
          <div className="flex flex-col items-center gap-4">
            {kind !== 'word' && (
              <div className="flex items-center gap-2 text-sm">
                {g.players.map((p, i) => (
                  <span key={p} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium ${
                    g.status === 'active' && g.turn === i ? 'bg-brand-100 text-brand-800 ring-1 ring-brand-300 dark:bg-brand-950 dark:text-brand-200 dark:ring-brand-800' : 'bg-zinc-100 dark:bg-zinc-800'
                  }`}>
                    <PlayerToken kind={kind} p={i} className={kind === 'tictactoe' ? 'size-4' : 'size-3'} />
                    {p === ME ? 'You' : 'Computer'}
                    {kind === 'dots' && <b className="tabular-nums">{g.scores[i]}</b>}
                  </span>
                ))}
              </div>
            )}
            <div className="flex w-full justify-center rounded-2xl bg-zinc-50 p-4 dark:bg-zinc-900">
              <Board g={g} canMove={myTurn} me={meIdx} onMove={play} />
            </div>
            <p className={`text-base font-semibold ${g.status === 'finished' && g.winners.includes(ME) ? 'text-brand-700 dark:text-brand-400' : ''}`}>{status}</p>
            {g.status === 'finished' && g.kind === 'word' && <p className="-mt-3 text-sm text-zinc-500">The word was <b className="font-mono">{g.word}</b></p>}
            <div className="flex gap-2">
              <button className="btn-primary" onClick={again}><RotateCcw className="size-4" /> {g.status === 'finished' ? 'Play again' : 'Restart'}</button>
            </div>
            {kind !== 'word' && <LevelPicker level={level} setLevel={setLevel} />}
            {kind === 'dots' && (
              <div className="flex items-center gap-2 text-sm">
                <span className="text-zinc-500">Board</span>
                {[3, 4, 5].map((n) => (
                  <button key={n} onClick={() => { setSize(n); setG(startGame('dots', round, n)); }}
                    className={`rounded-lg px-3 py-1 font-medium ${size === n ? 'bg-brand-700 text-white' : 'bg-zinc-100 dark:bg-zinc-800'}`}>
                    {n}×{n}
                  </button>
                ))}
              </div>
            )}
            {tally[kind] && (
              <p className="text-xs text-zinc-500">Your record: {tally[kind].w} won · {tally[kind].d} drawn · {tally[kind].l} lost</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function LevelPicker({ level, setLevel }: { level: Level; setLevel: (l: Level) => void }) {
  return (
    <div className="flex items-center justify-center gap-1 rounded-full bg-zinc-100 p-1 text-sm dark:bg-zinc-800" role="radiogroup" aria-label="Difficulty">
      {(['easy', 'medium', 'hard'] as const).map((l) => (
        <button key={l} role="radio" aria-checked={level === l} onClick={() => setLevel(l)}
          className={`rounded-full px-4 py-1 font-medium capitalize ${level === l ? 'bg-white shadow-sm dark:bg-zinc-950' : 'text-zinc-500'}`}>
          {l}
        </button>
      ))}
    </div>
  );
}
