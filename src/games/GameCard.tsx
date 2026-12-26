import { useEffect, useState } from 'react';
import { ChevronDown, CircleHelp, ChevronUp, Flag, LoaderCircle, RotateCcw, Trophy } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { errorMessage } from '../lib/errors';
import { useMe } from '../auth/AuthProvider';
import { useChat } from '../chat/ChatProvider';
import { displayName } from '../lib/format';
import type { Game } from '../lib/types';
import { ConfirmModal, Modal } from '../components/Modal';
import { useToast } from '../components/Toast';
import { Board, PlayerToken } from './Boards';
import { applyLocal, GAMES } from './logic';
import { applyShot, type Result, type Vec } from './pool';
import { BallsLeft, PoolPreview, PoolScreen } from './PoolTable';
import { poolNote } from './poolText';
import { HowToPlay } from './HowToPlay';
import { putGame, useGame, useMatch } from './store';
import { Scoreboard } from './Scoreboard';
import { NewGameDialog } from './NewGameDialog';
import { tr } from '../lib/i18n';

/** expanded: always show the board (game history). Otherwise finished games fold into one line. */
export function GameCard({ gameId, conversationId, expanded = false }: { gameId: string; conversationId: string; expanded?: boolean }) {
  const { id: me } = useMe();
  const { conversations } = useChat();
  const toast = useToast();
  const conv = conversations.find((c) => c.id === conversationId);
  const game = useGame(gameId);
  const [optimistic, setOptimistic] = useState<Game | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<null | 'resign' | 'scores' | 'rematch' | 'help'>(null);
  const [table, setTable] = useState(false);
  const [myWord, setMyWord] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const match = useMatch(game?.match_id);

  // Our own move shows at once; the server's version replaces it when it arrives.
  useEffect(() => { setOptimistic(null); }, [game?.updated_at]);
  const g = optimistic ?? game;
  const meIdx = g ? g.players.indexOf(me) : -1;

  // The chooser of a word game sees their word.
  useEffect(() => {
    if (game?.kind === 'word' && game.status === 'active' && game.players[0] === me && !myWord) {
      supabase.rpc('game_my_word', { game: game.id }).then(({ data }) => setMyWord((data as string) ?? null));
    }
  }, [game?.id, game?.kind, game?.status, game?.players, me, myWord]);

  if (!g || !conv) {
    return (
      <div className="flex h-24 w-64 items-center justify-center">
        <LoaderCircle className="size-5 animate-spin text-zinc-400" />
      </div>
    );
  }

  const info = GAMES.find((x) => x.kind === g.kind)!;
  const name = (id: string) => (id === me ? tr('You') : displayName(conv.members.find((m) => m.user_id === id)?.profile).split(' ')[0]);
  const active = g.status === 'active';
  const canMove = active && !busy && meIdx >= 0 && (g.kind === 'word' ? meIdx > 0 : g.turn === meIdx);

  async function move(m: number | string) {
    if (!g || !canMove) return;
    if (g.kind !== 'word') { // only the server knows the secret word
      const local = applyLocal(g, m, meIdx);
      if (!local) return;
      setOptimistic({ ...g, ...local } as Game);
    }
    setBusy(true);
    const { error } = await supabase.rpc('game_move', { game: g.id, move: String(m) });
    setBusy(false);
    if (error) {
      setOptimistic(null);
      toast(errorMessage(error));
    }
    // Normally the live update has arrived already; this covers a dropped connection.
    const { data } = await supabase.from('games').select('*').eq('id', g.id).single();
    if (data) putGame(data as Game);
  }

  async function shoot(cue: Vec, v: Vec, r: Result) {
    if (!g?.pool) return;
    const o = applyShot(g.pool, meIdx, cue, v, r);
    setOptimistic({
      ...g, pool: o.state, turn: o.turn,
      ...(o.winner === null ? {} : { status: 'finished' as const, ended: 'win' as const, winners: [g.players[o.winner]] }),
    });
    const { error } = await supabase.rpc('pool_shot', { game: g.id, shot: { v, cue, balls: r.balls, first: r.first } });
    if (error) {
      setOptimistic(null);
      toast(errorMessage(error));
    }
    const { data } = await supabase.from('games').select('*').eq('id', g.id).single();
    if (data) putGame(data as Game);
  }

  let status: string;
  if (active) {
    if (g.kind === 'word') status = meIdx === 0 ? tr('Your friends are guessing…') : meIdx > 0 ? tr('Guess a letter') : tr('{0} chose a word', name(g.players[0]));
    else status = g.turn === meIdx ? tr('Your turn') : tr('{0}’s turn', name(g.players[g.turn]));
  } else if (g.ended === 'resign') {
    status = tr('{0} gave up', name(g.resigned_by ?? ''));
  } else if (g.ended === 'draw') {
    status = g.kind === 'dots' && g.winners.length < g.players.length ? tr('Draw between {0}', g.winners.map(name).join(', ')) : tr('It’s a draw');
  } else if (g.kind === 'word' && g.winners.length > 0 && g.winners[0] !== g.players[0]) {
    status = g.winners.includes(me) ? tr('You found the word! 🎉') : tr('They found the word');
  } else {
    status = g.winners.includes(me) ? tr('You won! 🎉') : tr('{0} won', name(g.winners[0] ?? ''));
  }
  const highlight = active ? canMove : g.winners.includes(me) && g.ended !== 'draw';

  // Match: "Best of 3 · Game 2" and the running score.
  const matchLabel = match ? tr('Best of {0} · Game {1}', match.best_of, g.match_no ?? 1) : null;
  const matchScore = match ? match.players.map((p, i) => `${name(p)} ${match.wins[i]}`).join(' – ') : null;
  const lastOfMatch = !!match && match.status === 'finished' && (g.match_no ?? 0) === match.games_played;
  const score = match ? [...match.wins].sort((a, b) => b - a).join('–') : '';
  const matchResult = !lastOfMatch || !match ? null
    : match.winner ? (match.winner === me ? tr('🏆 You win the match {0}', score) : tr('🏆 {0} wins the match {1}', name(match.winner), score))
    : tr('The match is a draw');
  const nextInMatch = !active && !!match && match.status === 'active';
  const full = active || open || expanded || table;

  const rematchButton = !active && meIdx >= 0 && !nextInMatch && (
    <button className="inline-flex shrink-0 items-center gap-1 rounded-md bg-brand-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-brand-800" onClick={(e) => { e.stopPropagation(); setDialog('rematch'); }}>
      <RotateCcw className="size-3.5" />{' '}{tr('Play again')}
    </button>
  );

  const dialogs = (
    <div onClick={(e) => e.stopPropagation()}>
      {dialog === 'resign' && (
        <ConfirmModal
          title={tr('Give up?')}
          text={g.kind === 'word' && meIdx > 0 && g.players.length > 2
            ? tr('The game ends for everyone and the word chooser wins.')
            : tr('The game ends and counts as a loss for you.')}
          confirmLabel={tr('Give up')}
          danger
          onConfirm={async () => {
            const { error } = await supabase.rpc('game_resign', { game: g.id });
            if (error) toast(errorMessage(error));
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'help' && <HowToPlay kind={g.kind} onClose={() => setDialog(null)} />}
      {dialog === 'scores' && (
        <Modal title={tr('Games in this chat')} onClose={() => setDialog(null)}>
          <Scoreboard conv={conv} />
        </Modal>
      )}
      {dialog === 'rematch' && (
        <NewGameDialog
          conv={conv}
          initial={{ kind: g.kind, opponents: g.players.filter((p) => p !== me), size: g.size ?? undefined, bestOf: match?.best_of }}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );

  // Finished: one line with the result. "View" opens the final board.
  if (!full) {
    return (
      <div className="flex w-[min(18rem,calc(100vw-6rem))] items-center gap-2 text-zinc-900 dark:text-zinc-100">
        <span className="text-xl" aria-hidden>{info.emoji}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{tr(info.title)}</span>
          <span className={`block truncate text-xs ${highlight ? 'font-semibold text-brand-700 dark:text-brand-400' : 'text-zinc-500'}`}>{matchResult ?? status}</span>
          {matchScore && <span className="block truncate text-[11px] text-zinc-500">{tr('Game')}{' '}{g.match_no} · {matchScore}</span>}
        </span>
        <button className="inline-flex shrink-0 items-center gap-0.5 rounded-md px-2 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-200/60 dark:text-zinc-300 dark:hover:bg-zinc-800"
          onClick={(e) => { e.stopPropagation(); setOpen(true); }} aria-label={tr('Show the final board')}>
          {tr('View')}{' '}<ChevronDown className="size-3.5" />
        </button>
        {!active && meIdx >= 0 && !nextInMatch && (
          <button className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-700 text-white hover:bg-brand-800"
            onClick={(e) => { e.stopPropagation(); setDialog('rematch'); }} title={tr('Play again')} aria-label={tr('Play again')}>
            <RotateCcw className="size-4" />
          </button>
        )}
        {dialogs}
      </div>
    );
  }

  return (
    <div className="w-[min(18rem,calc(100vw-6rem))] text-zinc-900 dark:text-zinc-100">
      <div className="flex items-center gap-2 px-1 pb-2">
        <span className="text-lg" aria-hidden>{info.emoji}</span>
        <span className="flex-1 font-semibold">{tr(info.title)}</span>
        {!active && open && !expanded && (
          <button className="icon-btn size-7" onClick={(e) => { e.stopPropagation(); setOpen(false); }} title={tr('Fold')} aria-label={tr('Fold')}>
            <ChevronUp className="size-4" />
          </button>
        )}
        <button className="icon-btn size-7" onClick={(e) => { e.stopPropagation(); setDialog('help'); }} title={tr('How to play')} aria-label={tr('How to play')}>
          <CircleHelp className="size-4" />
        </button>
        <button className="icon-btn size-7" onClick={(e) => { e.stopPropagation(); setDialog('scores'); }} title={tr('Scores and past games')} aria-label={tr('Scores and past games')}>
          <Trophy className="size-4" />
        </button>
      </div>
      {matchLabel && (
        <p className="-mt-1 mb-2 px-1 text-xs text-zinc-500">
          {matchLabel} · <span className="font-semibold text-zinc-700 dark:text-zinc-300">{matchScore}</span>
        </p>
      )}

      <div className="mb-2 flex flex-wrap gap-1.5 px-1">
        {g.players.map((p, i) => (
          <span
            key={p}
            className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${
              active && g.kind !== 'word' && g.turn === i ? 'bg-brand-100 text-brand-800 ring-1 ring-brand-300 dark:bg-brand-950 dark:text-brand-200 dark:ring-brand-800' : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
            }`}
          >
            {g.kind === 'word'
              ? <span aria-hidden>{i === 0 ? '🤫' : '🔍'}</span>
              : g.kind === 'pool' ? null : <PlayerToken kind={g.kind} p={i} className={g.kind === 'tictactoe' ? 'size-3.5' : 'size-2.5'} />}
            {name(p)}
            {g.kind === 'dots' && <b className="tabular-nums">{g.scores[i]}</b>}
            {g.kind === 'pool' && g.pool?.groups[i] && <BallsLeft s={g.pool} player={i} />}
          </span>
        ))}
      </div>

      <div data-board className="flex justify-center rounded-xl bg-zinc-50 p-2 dark:bg-zinc-950/60" onClick={(e) => e.stopPropagation()}>
{g.kind === 'pool' && g.pool ? (
          <button type="button" className="relative block w-full overflow-hidden rounded-xl" onClick={() => setTable(true)}>
            <PoolPreview s={g.pool} />
            <span className={`absolute inset-x-0 bottom-2 mx-auto w-fit rounded-full px-4 py-1.5 text-sm font-semibold shadow ${canMove ? 'bg-accent-400 text-zinc-900' : 'bg-white/90 text-zinc-800'}`}>
              {canMove ? tr('Take your shot') : tr('Open table view')}
            </span>
          </button>
        ) : (
          <Board g={myWord && g.kind === 'word' && active ? { ...g, word: myWord } : g} canMove={canMove} me={meIdx >= 0 ? meIdx : null} onMove={move} />
        )}
        {table && g.pool && (
          <PoolScreen
            title={`🎱 ${tr('Billiards')}`} s={g.pool} canShoot={canMove} me={meIdx >= 0 ? meIdx : null} turn={active ? g.turn : null}
            names={g.players.map(name)} status={active ? poolNote(g.pool, g.players.map(name), g.turn, meIdx) : status}
            onShot={shoot} onHelp={() => setDialog('help')} onClose={() => setTable(false)}
          />
        )}
      </div>

      <div className="mt-2 flex items-center gap-2 px-1" onClick={(e) => e.stopPropagation()}>
        <span className={`flex-1 text-sm font-semibold ${highlight ? 'text-brand-700 dark:text-brand-400' : 'text-zinc-600 dark:text-zinc-400'}`}>
          {busy ? tr('Sending…') : status}
        </span>
        {active && meIdx >= 0 && (
          <button className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-zinc-500 hover:bg-zinc-200/60 dark:hover:bg-zinc-800" onClick={() => setDialog('resign')}>
            <Flag className="size-3.5" />{' '}{tr('Give up')}
          </button>
        )}
        {nextInMatch && <span className="text-xs text-zinc-500">{tr('Next game below ↓')}</span>}
        {rematchButton}
      </div>
      {matchResult && <p className="mt-1 px-1 text-sm font-semibold text-brand-800 dark:text-accent-300">{matchResult}</p>}
      {g.kind === 'word' && !active && g.word && (
        <p className="mt-1 px-1 text-xs text-zinc-500">{tr('The word was')}{' '}<b className="font-mono tracking-wider">{g.word}</b></p>
      )}

      {dialogs}
    </div>
  );
}

