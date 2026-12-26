import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Trophy } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { Conversation, Game } from '../lib/types';
import { displayName } from '../lib/format';
import { GameCard } from './GameCard';
import { putGame } from './store';
import { useMe } from '../auth/AuthProvider';
import { Avatar } from '../components/Avatar';
import { GAMES, type GameKind } from './logic';
import { locale, tr } from '../lib/i18n';

type Row = { user_id: string; kind: GameKind; played: number; wins: number; draws: number; losses: number; points: number };

/** Scores and past games of a chat, as two tabs. */
export function Scoreboard({ conv }: { conv: Conversation }) {
  const [tab, setTab] = useState<'scores' | 'history'>('scores');
  return (
    <div>
      <div className="mb-3 flex gap-1 rounded-full bg-zinc-100 p-1 text-sm dark:bg-zinc-800" role="tablist">
        {([['scores', 'Scores'], ['history', 'Past games']] as const).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`flex-1 rounded-full px-3 py-1 font-medium ${tab === k ? 'bg-white shadow-sm dark:bg-zinc-950' : 'text-zinc-500'}`}>
            {tr(label)}
          </button>
        ))}
      </div>
      {tab === 'scores' ? <ScoreTable conv={conv} /> : <GameHistory conv={conv} />}
    </div>
  );
}

/** Points per person in this chat: win 3, draw 1, loss 0. */
function ScoreTable({ conv }: { conv: Conversation }) {
  const { id: me } = useMe();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [kind, setKind] = useState<GameKind | 'all'>('all');
  const [matchWins, setMatchWins] = useState<Record<string, { matches: number; won: number }>>({});

  useEffect(() => {
    supabase.rpc('game_scores', { conv: conv.id }).then(({ data, error }) => {
      if (error) console.error(error);
      setRows(((data ?? []) as Row[]).map((r) => ({
        ...r, played: +r.played, wins: +r.wins, draws: +r.draws, losses: +r.losses, points: +r.points,
      })));
    });
    supabase.rpc('match_scores', { conv: conv.id }).then(({ data }) => {
      const rows = (data ?? []) as { user_id: string; matches: number; match_wins: number }[];
      setMatchWins(Object.fromEntries(rows.map((r) => [r.user_id, { matches: +r.matches, won: +r.match_wins }])));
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
        {tr('No games finished in this chat yet. Tap 🎮 next to the message box to start one.')}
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
              {k === 'all' ? tr('All games') : tr(GAMES.find((g) => g.kind === k)!.title)}
            </button>
          ))}
        </div>
      )}
      <ol className="divide-y divide-zinc-100 rounded-xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
        {rows === null && <li className="px-3 py-3 text-sm text-zinc-500">{tr('Loading…')}</li>}
        {table.map((r, i) => {
          const p = conv.members.find((m) => m.user_id === r.user_id)?.profile;
          return (
            <li key={r.user_id} className="flex items-center gap-3 px-3 py-2">
              <span className={`w-5 text-center text-sm font-bold ${i === 0 ? 'text-accent-500' : 'text-zinc-400'}`}>
                {i === 0 ? <Trophy className="mx-auto size-4" /> : i + 1}
              </span>
              <Avatar name={p?.display_name ?? '?'} seed={r.user_id} path={p?.avatar_path} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{r.user_id === me ? tr('You') : p?.display_name ?? tr('Former member')}</span>
                <span className="block text-xs text-zinc-500">
                  {tr('{0} won · {1} drawn · {2} lost', r.wins, r.draws, r.losses)}
                  {kind === 'all' && matchWins[r.user_id]?.matches ? tr(' · 🏆 {0} of {1} matches', matchWins[r.user_id].won, matchWins[r.user_id].matches) : ''}
                </span>
              </span>
              <span className="text-right">
                <span className="block text-lg leading-none font-bold tabular-nums">{r.points}</span>
                <span className="text-[11px] text-zinc-500">{tr('points')}</span>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="mt-1.5 text-xs text-zinc-500">{tr('Win 3 points · draw 1 · loss 0')}</p>
    </div>
  );
}

/** Every game in this chat, newest first. Tap one to see its board. */
function GameHistory({ conv }: { conv: Conversation }) {
  const { id: me } = useMe();
  const [games, setGames] = useState<Game[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [limit, setLimit] = useState(20);

  useEffect(() => {
    supabase.from('games').select('*').eq('conversation_id', conv.id)
      .order('created_at', { ascending: false }).limit(limit + 1)
      .then(({ data, error }) => {
        if (error) return console.error(error);
        (data as Game[]).forEach(putGame);
        setGames(data as Game[]);
      });
  }, [conv.id, limit]);

  const name = (id: string) => (id === me ? tr('You') : displayName(conv.members.find((m) => m.user_id === id)?.profile).split(' ')[0]);
  const result = (g: Game) => {
    if (g.status === 'active') return tr('In progress');
    if (g.ended === 'resign') return tr('{0} gave up', name(g.resigned_by ?? ''));
    if (g.ended === 'draw') return tr('Draw');
    if (g.kind === 'word' && g.winners[0] !== g.players[0]) return g.winners.includes(me) ? tr('You found the word') : tr('Word found');
    return g.winners[0] === me ? tr('You won') : tr('{0} won', name(g.winners[0] ?? ''));
  };

  if (games === null) return <p className="px-1 text-sm text-zinc-500">{tr('Loading…')}</p>;
  if (games.length === 0) return <p className="rounded-xl bg-zinc-50 px-4 py-3 text-center text-sm text-zinc-500 dark:bg-zinc-900">{tr('No games in this chat yet.')}</p>;

  return (
    <div>
      <ul className="divide-y divide-zinc-100 rounded-xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
        {games.slice(0, limit).map((g) => {
          const info = GAMES.find((x) => x.kind === g.kind)!;
          const isOpen = open === g.id;
          const won = g.status === 'finished' && g.ended !== 'draw' && g.winners.includes(me);
          return (
            <li key={g.id}>
              <button onClick={() => setOpen(isOpen ? null : g.id)} aria-expanded={isOpen}
                className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900">
                <span className="text-lg" aria-hidden>{info.emoji}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">
                    {tr(info.title)}{g.match_no ? tr(' · match game {0}', g.match_no) : ''}
                  </span>
                  <span className="block truncate text-xs text-zinc-500">
                    {g.players.map(name).join(', ')} · {new Date(g.created_at).toLocaleDateString(locale(), { day: 'numeric', month: 'short' })}
                  </span>
                </span>
                <span className={`shrink-0 text-xs font-semibold ${won ? 'text-brand-700 dark:text-brand-400' : g.status === 'active' ? 'text-accent-500' : 'text-zinc-500'}`}>{result(g)}</span>
                {isOpen ? <ChevronUp className="size-4 text-zinc-400" /> : <ChevronDown className="size-4 text-zinc-400" />}
              </button>
              {isOpen && (
                <div className="flex justify-center px-2 pb-3">
                  <GameCard gameId={g.id} conversationId={conv.id} expanded />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {games.length > limit && (
        <button className="mt-2 w-full text-center text-sm font-medium text-brand-700 hover:underline dark:text-brand-400" onClick={() => setLimit((n) => n + 20)}>
          {tr('Show older games')}
        </button>
      )}
    </div>
  );
}
