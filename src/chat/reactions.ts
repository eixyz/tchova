// Reactions per message, shared by every bubble on screen. Pages of messages
// load their reactions in one query; live changes arrive as "reaction_changed"
// with the message's full list.
import { useSyncExternalStore } from 'react';
import { supabase } from '../lib/supabase';

export type Reaction = { user_id: string; emoji: string };
export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

const byMessage = new Map<string, Reaction[]>();
const listeners = new Set<() => void>();
const EMPTY: Reaction[] = [];
const emit = () => listeners.forEach((l) => l());

export function setReactions(messageId: string, list: Reaction[]) {
  byMessage.set(messageId, list);
  emit();
}

export async function loadReactions(messageIds: string[]) {
  const ids = messageIds.filter((id) => !id.startsWith('local-'));
  if (ids.length === 0) return;
  const { data, error } = await supabase
    .from('message_reactions')
    .select('message_id, user_id, emoji, created_at')
    .in('message_id', ids)
    .order('created_at');
  if (error) return console.error(error);
  const grouped = new Map<string, Reaction[]>(ids.map((id) => [id, []]));
  for (const r of data) grouped.get(r.message_id)?.push({ user_id: r.user_id, emoji: r.emoji });
  grouped.forEach((list, id) => byMessage.set(id, list));
  emit();
}

export function useReactions(messageId: string): Reaction[] {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => byMessage.get(messageId) ?? EMPTY,
  );
}

/** Optimistic: shows the change at once, then asks the server; reverts on error. */
export async function react(messageId: string, me: string, emoji: string): Promise<string | null> {
  const before = byMessage.get(messageId) ?? [];
  const mine = before.find((r) => r.user_id === me);
  const others = before.filter((r) => r.user_id !== me);
  setReactions(messageId, mine?.emoji === emoji ? others : [...others, { user_id: me, emoji }]);
  const { error } = await supabase.rpc('react', { message: messageId, emoji });
  if (error) { setReactions(messageId, before); return error.message; }
  return null;
}
