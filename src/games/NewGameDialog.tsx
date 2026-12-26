import { useState } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, Bot, Eye, EyeOff } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { errorMessage } from '../lib/errors';
import { useMe } from '../auth/AuthProvider';
import { useChat } from '../chat/ChatProvider';
import type { Conversation } from '../lib/types';
import { Modal } from '../components/Modal';
import { Avatar } from '../components/Avatar';
import { useToast } from '../components/Toast';
import { cleanWord, GAMES, validWord, type GameKind } from './logic';

const MAX_OPPONENTS: Record<GameKind, number> = { tictactoe: 1, connect4: 1, dots: 3, word: 9 };

export function NewGameDialog({ conv, onClose, initial }: {
  conv: Conversation;
  onClose: () => void;
  initial?: { kind: GameKind; opponents: string[]; size?: number; bestOf?: number };
}) {
  const { id: me } = useMe();
  const { blocked } = useChat();
  const toast = useToast();
  const others = conv.members.filter((m) => m.user_id !== me && m.profile && !blocked.has(m.user_id));
  const [kind, setKind] = useState<GameKind | null>(initial?.kind ?? null);
  const [chosen, setChosen] = useState<string[]>(() =>
    initial?.opponents.filter((id) => others.some((o) => o.user_id === id))
    ?? (others.length === 1 ? [others[0].user_id] : []));
  const [word, setWord] = useState('');
  const [showWord, setShowWord] = useState(false);
  const [size, setSize] = useState<number>(initial?.size ?? 0);
  const [busy, setBusy] = useState(false);
  const [bestOf, setBestOf] = useState<number>(initial?.bestOf ?? 1);

  const max = kind ? MAX_OPPONENTS[kind] : 1;
  const picked = chosen.slice(0, max);
  const cleaned = cleanWord(word);
  const ready = !!kind && picked.length >= 1 && (kind !== 'word' || validWord(cleaned));

  function toggle(id: string) {
    setChosen((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      return max === 1 ? [id] : [...prev.slice(0, max - 1), id];
    });
  }

  async function start() {
    if (!ready) return;
    setBusy(true);
    const grid = kind === 'dots' && size ? size : null;
    const { error } = kind !== 'word' && bestOf > 1
      ? await supabase.rpc('create_match', { conv: conv.id, game_kind: kind, opponents: picked, best_of: bestOf, grid })
      : await supabase.rpc('create_game', {
        conv: conv.id,
        game_kind: kind,
        opponents: picked,
        secret_word: kind === 'word' ? cleaned : null,
        grid,
      });
    setBusy(false);
    if (error) return toast(errorMessage(error));
    onClose();
  }

  if (!kind) {
    return (
      <Modal title="Play a game" onClose={onClose}>
        <div className="grid grid-cols-2 gap-2">
          {GAMES.map((g) => (
            <button
              key={g.kind}
              onClick={() => setKind(g.kind)}
              disabled={others.length === 0}
              className="flex flex-col items-start gap-1 rounded-xl border border-zinc-200 p-3 text-left transition hover:border-brand-500 hover:bg-brand-50 disabled:opacity-50 dark:border-zinc-800 dark:hover:bg-brand-950"
            >
              <span className="text-2xl">{g.emoji}</span>
              <span className="text-sm font-semibold">{g.title}</span>
              <span className="text-xs text-zinc-500">{g.players} · {g.blurb}</span>
            </button>
          ))}
        </div>
        {others.length === 0 && <p className="mt-3 text-sm text-zinc-500">There is nobody else in this chat to play with.</p>}
        <Link
          to="/games"
          onClick={onClose}
          className="mt-3 flex items-center gap-3 rounded-xl bg-zinc-100 px-3 py-2.5 text-sm font-medium hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700"
        >
          <Bot className="size-5 text-brand-700 dark:text-brand-400" /> Play against the computer
        </Link>
      </Modal>
    );
  }

  const info = GAMES.find((g) => g.kind === kind)!;
  return (
    <Modal
      title={`${info.emoji} ${info.title}`}
      onClose={onClose}
      footer={(
        <>
          {!initial && <button className="btn-secondary mr-auto" onClick={() => setKind(null)}><ArrowLeft className="size-4" /> Back</button>}
          <button className="btn-primary" disabled={!ready || busy} onClick={start}>{kind !== 'word' && bestOf > 1 ? 'Start match' : 'Start game'}</button>
        </>
      )}
    >
      {conv.is_group || others.length > 1 ? (
        <>
          <p className="label">
            {kind === 'word' ? 'Who guesses?' : max === 1 ? 'Play with' : `Play with (up to ${max})`}
          </p>
          <ul className="scroll-thin max-h-56 space-y-0.5 overflow-y-auto">
            {others.map((m) => {
              const on = picked.includes(m.user_id);
              return (
                <li key={m.user_id}>
                  <button
                    onClick={() => toggle(m.user_id)}
                    className={`flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left ${on ? 'bg-brand-50 dark:bg-brand-950' : 'hover:bg-zinc-50 dark:hover:bg-zinc-900'}`}
                  >
                    <Avatar name={m.profile!.display_name} seed={m.user_id} path={m.profile!.avatar_path} size="sm" />
                    <span className="flex-1 truncate text-sm font-medium">{m.profile!.display_name}</span>
                    <input type={max === 1 ? 'radio' : 'checkbox'} readOnly checked={on} tabIndex={-1} className="size-4 accent-brand-700" />
                  </button>
                </li>
              );
            })}
          </ul>
          {kind === 'word' && others.length > 1 && (
            <button className="mt-1 text-xs font-medium text-brand-700 hover:underline dark:text-brand-400" onClick={() => setChosen(others.slice(0, 9).map((o) => o.user_id))}>
              Everyone
            </button>
          )}
        </>
      ) : (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          With {others[0]?.profile?.display_name}. {kind === 'word' ? 'They guess, you choose the word.' : 'You go first.'}
        </p>
      )}

      {kind === 'dots' && (
        <div className="mt-4">
          <p className="label">Board</p>
          <div className="flex gap-2">
            {[3, 4, 5].map((n) => {
              const auto = size === 0 && n === (picked.length > 1 ? 4 : 3);
              return (
                <button key={n} onClick={() => setSize(n)}
                  className={`flex-1 rounded-lg border px-3 py-2 text-sm font-medium ${size === n || auto ? 'border-brand-600 bg-brand-50 text-brand-800 dark:bg-brand-950 dark:text-brand-200' : 'border-zinc-200 dark:border-zinc-800'}`}>
                  {n} × {n}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {kind !== 'word' && (
        <div className="mt-4">
          <p className="label">How long?</p>
          <div className="flex gap-2" role="radiogroup">
            {[[1, 'One game'], [3, 'Best of 3'], [5, 'Best of 5']].map(([n, label]) => (
              <button key={n} role="radio" aria-checked={bestOf === n} onClick={() => setBestOf(n as number)}
                className={`flex-1 rounded-lg border px-2 py-2 text-sm font-medium ${bestOf === n ? 'border-brand-600 bg-brand-50 text-brand-800 dark:bg-brand-950 dark:text-brand-200' : 'border-zinc-200 dark:border-zinc-800'}`}>
                {label}
              </button>
            ))}
          </div>
          {bestOf > 1 && (
            <p className="mt-1 text-xs text-zinc-500">
              First to {Math.floor(bestOf / 2) + 1} wins takes the match. The next game starts by itself and you take turns going first.
            </p>
          )}
        </div>
      )}

      {kind === 'word' && (
        <div className="mt-4">
          <label className="label" htmlFor="secret-word">Your secret word or short phrase</label>
          <div className="relative">
            <input
              id="secret-word"
              className="input pr-10 font-mono tracking-wider uppercase"
              type={showWord ? 'text' : 'password'}
              autoComplete="off"
              maxLength={30}
              value={word}
              onChange={(e) => setWord(e.target.value)}
              placeholder="e.g. Costa do Sol"
            />
            <button type="button" className="icon-btn absolute top-0.5 right-0.5 size-8" onClick={() => setShowWord((v) => !v)} aria-label={showWord ? 'Hide word' : 'Show word'}>
              {showWord ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
          <p className={`mt-1 text-xs ${word && !validWord(cleaned) ? 'text-red-600' : 'text-zinc-500'}`}>
            3 to 30 letters, A to Z (accents are removed). 6 wrong guesses and you win.
          </p>
        </div>
      )}
    </Modal>
  );
}
