// Status updates (24 hours), shared by the sidebar and the viewer. The
// database decides who can see what; "status_changed" on the user's channel
// says when to look again.
import { useSyncExternalStore } from 'react';
import { supabase } from '../lib/supabase';
import { shrinkImage } from '../lib/storage';
import type { Profile } from '../lib/types';

export type Status = {
  id: string; user_id: string; body: string | null; bg: number; photo_path: string | null;
  created_at: string; expires_at: string; profile: Profile | null;
};
export type StatusGroup = { user_id: string; profile: Profile | null; items: Status[]; unseen: boolean };

export const STATUS_BG = [
  'from-brand-600 to-brand-900', 'from-orange-400 to-rose-600', 'from-sky-500 to-indigo-700', 'from-fuchsia-500 to-purple-800',
  'from-amber-300 to-orange-600', 'from-teal-400 to-cyan-800', 'from-rose-500 to-red-900', 'from-zinc-500 to-zinc-900',
];

let list: Status[] = [];
let seen = new Set<string>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
let timer: ReturnType<typeof setTimeout> | undefined;

export async function loadStatuses(me: string) {
  const [s, v] = await Promise.all([
    supabase.from('statuses').select('*, profile:profiles!statuses_user_id_fkey (*)').order('created_at'),
    supabase.from('status_views').select('status_id').eq('viewer_id', me),
  ]);
  if (s.error) return console.error(s.error);
  list = s.data as Status[];
  // Keep what was just seen here, in case the server has not saved it yet.
  seen = new Set([...(v.data ?? []).map((r) => r.status_id as string), ...list.filter((x) => seen.has(x.id)).map((x) => x.id)]);
  emit();
}

export function scheduleStatuses(me: string) {
  clearTimeout(timer);
  timer = setTimeout(() => { void loadStatuses(me); }, 300);
}

export function clearStatuses() { list = []; seen = new Set(); emit(); }

export function useStatuses(): Status[] {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => list);
}

/** One group per person: mine first, then those with something new. */
export function groupStatuses(all: Status[], me: string): { mine: StatusGroup | null; others: StatusGroup[] } {
  const now = Date.now();
  const by = new Map<string, StatusGroup>();
  for (const s of all) {
    if (Date.parse(s.expires_at) <= now) continue;
    const g = by.get(s.user_id) ?? { user_id: s.user_id, profile: s.profile, items: [], unseen: false };
    g.items.push(s);
    if (!seen.has(s.id)) g.unseen = true;
    by.set(s.user_id, g);
  }
  const mine = by.get(me) ?? null;
  by.delete(me);
  const last = (g: StatusGroup) => g.items[g.items.length - 1].created_at;
  return { mine, others: [...by.values()].sort((a, b) => Number(b.unseen) - Number(a.unseen) || last(b).localeCompare(last(a))) };
}

export const wasSeen = (id: string) => seen.has(id);

export function viewStatus(id: string, reaction?: string) {
  if (seen.has(id) && !reaction) return;
  seen = new Set(seen).add(id);
  list = [...list]; // new identity: rings update
  emit();
  return supabase.rpc('view_status', { status: id, reaction: reaction ?? null });
}

export async function postStatus(me: string, input: { body: string; bg: number; photo: File | null }) {
  const id = crypto.randomUUID();
  let photo_path: string | null = null;
  if (input.photo) {
    const f = await shrinkImage(input.photo);
    photo_path = `${me}/${id}.${f.type.split('/')[1] || 'jpg'}`;
    const { error } = await supabase.storage.from('statuses').upload(photo_path, f, { contentType: f.type });
    if (error) throw error;
  }
  const { error } = await supabase.from('statuses').insert({ id, body: input.body.trim() || null, bg: input.bg, photo_path });
  if (error) {
    if (photo_path) await supabase.storage.from('statuses').remove([photo_path]);
    throw error;
  }
  await loadStatuses(me);
}

export async function deleteStatus(me: string, s: Status) {
  const { error } = await supabase.from('statuses').delete().eq('id', s.id);
  if (error) throw error;
  if (s.photo_path) await supabase.storage.from('statuses').remove([s.photo_path]);
  await loadStatuses(me);
}

const urls = new Map<string, Promise<string | null>>();
export function statusPhotoUrl(path: string): Promise<string | null> {
  let p = urls.get(path);
  if (!p) {
    // Valid as long as the status itself at most.
    p = supabase.storage.from('statuses').createSignedUrl(path, 6 * 3600).then(({ data }) => {
      if (!data) urls.delete(path);
      return data?.signedUrl ?? null;
    });
    urls.set(path, p);
  }
  return p;
}
