import { useEffect, useMemo, useState } from 'react';
import { Trophy } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { Conversation } from '../lib/types';
import { useMe } from '../auth/AuthProvider';
import { Avatar } from '../components/Avatar';
import { GAMES, type GameKind } from './logic';

type Row = { user_id: string; kind: GameKind; played: number; wins: number; draws: number; losses: number; points: number };

/** Points per person in this chat: win 3, draw 1, loss 0. */
export function Scoreboard({ conv }: { conv: Conversation }) {
  const { id: me } = useMe();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [kind, setKind] = useState<GameKind | 'all'>('all');

  useEffect(() => {
    supabase.rpc('game_scores', { conv: conv.id }).then(({ data, error }) => {
      if (error) console.error(error);
      setRows(((data ?? []) as Row[]).map((r) => ({
        ...r, played: +r.played, wins: +r.wins, draws: +r.draws, losses: +r.losses, points: +r.points,
      })));
    });
  }, [conv.id]);

  const table = useMemo(() => {
    const by = new Map<string, Row>();
    for (const r of rows ?? []) {
      if (kind !== 'all' && r.kind !== kind) continue;
      const t = by.get(r.user_id) ?? { ...r, played: 0, wins: 0, draws: 0, losses: 0, points: 0 };
      t.played += r.played; t.wins += r.wins; t.draws += r.draws; t.losses += r.losses; t.points += r.points;
      by.set(r.user_id, t);
    }
    return [...by.values()].sort((a, b) => b.points - a.points || b.wins - a.wins || a.played - b.played);
  }, [rows, kind]);

  const kindsPlayed = new Set((rows ?? []).map((r) => r.kind));
  if (rows && rows.length === 0) {
    return (
      <p className="rounded-xl bg-zinc-50 px-4 py-3 text-center text-sm text-zinc-500 dark:bg-zinc-900">
        No games finished in this chat yet. Tap 🎮 next to the message box to start one.
      </p>
    );
  }

  return (
    <div>
      {kindsPlayed.size > 1 && (
        <div className="scroll-thin mb-2 flex gap-1 overflow-x-auto pb-1">
          {(['all', ...GAMES.map((g) => g.kind).filter((k) => kindsPlayed.has(k))] as const).map((k) => (
            <button
              key={k}
              onClick={() => setKind(k)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ${
                kind === k ? 'bg-brand-700 text-white' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300'
              }`}
            >
              {k === 'all' ? 'All games' : GAMES.find((g) => g.kind === k)!.title}
            </button>
          ))}
        </div>
      )}
      <ol className="divide-y divide-zinc-100 rounded-xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
        {rows === null && <li className="px-3 py-3 text-sm text-zinc-500">Loading…</li>}
        {table.map((r, i) => {
          const p = conv.members.find((m) => m.user_id === r.user_id)?.profile;
          return (
            <li key={r.user_id} className="flex items-center gap-3 px-3 py-2">
              <span className={`w-5 text-center text-sm font-bold ${i === 0 ? 'text-accent-500' : 'text-zinc-400'}`}>
                {i === 0 ? <Trophy className="mx-auto size-4" /> : i + 1}
              </span>
              <Avatar name={p?.display_name ?? '?'} seed={r.user_id} path={p?.avatar_path} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{r.user_id === me ? 'You' : p?.display_name ?? 'Former member'}</span>
                <span className="block text-xs text-zinc-500">{r.wins} won · {r.draws} drawn · {r.losses} lost</span>
              </span>
              <span className="text-right">
                <span className="block text-lg leading-none font-bold tabular-nums">{r.points}</span>
                <span className="text-[11px] text-zinc-500">points</span>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="mt-1.5 text-xs text-zinc-500">Win 3 points · draw 1 · loss 0</p>
    </div>
  );
}
