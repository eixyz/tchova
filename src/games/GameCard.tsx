import { useEffect, useState } from 'react';
import { Flag, LoaderCircle, RotateCcw, Trophy } from 'lucide-react';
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
import { putGame, useGame } from './store';
import { Scoreboard } from './Scoreboard';
import { NewGameDialog } from './NewGameDialog';

export function GameCard({ gameId, conversationId }: { gameId: string; conversationId: string }) {
  const { id: me } = useMe();
  const { conversations } = useChat();
  const toast = useToast();
  const conv = conversations.find((c) => c.id === conversationId);
  const game = useGame(gameId);
  const [optimistic, setOptimistic] = useState<Game | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<null | 'resign' | 'scores' | 'rematch'>(null);
  const [myWord, setMyWord] = useState<string | null>(null);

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
  const name = (id: string) => (id === me ? 'You' : displayName(conv.members.find((m) => m.user_id === id)?.profile).split(' ')[0]);
  const active = g.status === 'active';
  const canMove = active && !busy && meIdx >= 0 && (g.kind === 'word' ? meIdx > 0 : g.turn === meIdx);

  async function move(m: number | string) {
    if (!g || !canMove) return;
    const local = applyLocal(g, m, meIdx);
    if (!local) return;
    setOptimistic({ ...g, ...local } as Game);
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

  let status: string;
  if (active) {
    if (g.kind === 'word') status = meIdx === 0 ? 'Your friends are guessing…' : meIdx > 0 ? 'Guess a letter' : `${name(g.players[0])} chose a word`;
    else status = g.turn === meIdx ? 'Your turn' : `${name(g.players[g.turn])}’s turn`;
  } else if (g.ended === 'resign') {
    status = `${name(g.resigned_by ?? '')} gave up`;
  } else if (g.ended === 'draw') {
    status = g.kind === 'dots' && g.winners.length < g.players.length ? `Draw between ${g.winners.map(name).join(' and ')}` : 'It’s a draw';
  } else if (g.kind === 'word' && g.winners.length > 0 && g.winners[0] !== g.players[0]) {
    status = g.winners.includes(me) ? 'You found the word! 🎉' : 'They found the word';
  } else {
    status = g.winners.includes(me) ? 'You won! 🎉' : `${name(g.winners[0] ?? '')} won`;
  }
  const highlight = active ? canMove : g.winners.includes(me) && g.ended !== 'draw';

  return (
    <div className="w-[min(18rem,calc(100vw-6rem))] text-zinc-900 dark:text-zinc-100">
      <div className="flex items-center gap-2 px-1 pb-2">
        <span className="text-lg" aria-hidden>{info.emoji}</span>
        <span className="flex-1 font-semibold">{info.title}</span>
        <button className="icon-btn size-7" onClick={(e) => { e.stopPropagation(); setDialog('scores'); }} title="Scores" aria-label="Scores">
          <Trophy className="size-4" />
        </button>
      </div>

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
              : <PlayerToken kind={g.kind} p={i} className={g.kind === 'tictactoe' ? 'size-3.5' : 'size-2.5'} />}
            {name(p)}
            {g.kind === 'dots' && <b className="tabular-nums">{g.scores[i]}</b>}
          </span>
        ))}
      </div>

      <div className="flex justify-center rounded-xl bg-zinc-50 p-2 dark:bg-zinc-950/60" onClick={(e) => e.stopPropagation()}>
        <Board g={myWord && g.kind === 'word' && active ? { ...g, word: myWord } : g} canMove={canMove} me={meIdx >= 0 ? meIdx : null} onMove={move} />
      </div>

      <div className="mt-2 flex items-center gap-2 px-1" onClick={(e) => e.stopPropagation()}>
        <span className={`flex-1 text-sm font-semibold ${highlight ? 'text-brand-700 dark:text-brand-400' : 'text-zinc-600 dark:text-zinc-400'}`}>
          {busy ? 'Sending…' : status}
        </span>
        {active && meIdx >= 0 && (
          <button className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-zinc-500 hover:bg-zinc-200/60 dark:hover:bg-zinc-800" onClick={() => setDialog('resign')}>
            <Flag className="size-3.5" /> Give up
          </button>
        )}
        {!active && meIdx >= 0 && (
          <button className="inline-flex items-center gap-1 rounded-md bg-brand-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-brand-800" onClick={() => setDialog('rematch')}>
            <RotateCcw className="size-3.5" /> Play again
          </button>
        )}
      </div>
      {g.kind === 'word' && !active && g.word && (
        <p className="mt-1 px-1 text-xs text-zinc-500">The word was <b className="font-mono tracking-wider">{g.word}</b></p>
      )}

      <div onClick={(e) => e.stopPropagation()}>
      {dialog === 'resign' && (
        <ConfirmModal
          title="Give up?"
          text={g.kind === 'word' && meIdx > 0 && g.players.length > 2
            ? 'The game ends for everyone and the word chooser wins.'
            : 'The game ends and counts as a loss for you.'}
          confirmLabel="Give up"
          danger
          onConfirm={async () => {
            const { error } = await supabase.rpc('game_resign', { game: g.id });
            if (error) toast(errorMessage(error));
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'scores' && (
        <Modal title="Scores in this chat" onClose={() => setDialog(null)}>
          <Scoreboard conv={conv} />
        </Modal>
      )}
      {dialog === 'rematch' && (
        <NewGameDialog
          conv={conv}
          initial={{ kind: g.kind, opponents: g.players.filter((p) => p !== me), size: g.size ?? undefined }}
          onClose={() => setDialog(null)}
        />
      )}
      </div>
    </div>
  );
}

