// Chat games, shared by every card on screen. Live updates arrive on the
// user's private channel ("game_updated", see ChatProvider) and land here.
import { useEffect, useSyncExternalStore } from 'react';
import { supabase } from '../lib/supabase';
import type { Game, Match } from '../lib/types';

const games = new Map<string, Game>();
const listeners = new Set<() => void>();
const loading = new Set<string>();
let queue: string[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

function emit() {
  listeners.forEach((l) => l());
}

export function putGame(g: Game) {
  const old = games.get(g.id);
  if (old && old.updated_at > g.updated_at) return;
  games.set(g.id, g);
  // A game of a match changed: the match score may have too.
  if (g.match_id && (!old || old.status !== g.status || !matches.has(g.match_id))) loadMatch(g.match_id);
  emit();
}

const matches = new Map<string, Match>();

export async function loadMatch(id: string) {
  const { data } = await supabase.from('game_matches').select('*').eq('id', id).maybeSingle();
  if (data) { matches.set(id, data as Match); emit(); }
}

export function useMatch(id: string | null | undefined): Match | undefined {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => (id ? matches.get(id) : undefined),
  );
}

/** Fetch games we do not have yet, a few at a time. */
function request(id: string) {
  if (games.has(id) || loading.has(id)) return;
  loading.add(id);
  queue.push(id);
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const ids = queue;
    queue = [];
    const { data, error } = await supabase.from('games').select('*').in('id', ids);
    ids.forEach((x) => loading.delete(x));
    if (error) return console.error(error);
    (data as Game[]).forEach(putGame);
  }, 30);
}

/** After reconnecting: refetch the games we know about. */
export async function refreshGames() {
  const ids = [...games.keys()];
  if (!ids.length) return;
  const { data } = await supabase.from('games').select('*').in('id', ids);
  (data as Game[] | null)?.forEach(putGame);
}

export function useGame(id: string): Game | undefined {
  const g = useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => games.get(id),
  );
  useEffect(() => { request(id); }, [id]);
  return g;
}
