import { locale, tr } from './i18n';
import type { Conversation, Message, Profile } from './types';

// Made on first use and again when the language changes.
const cache = new Map<string, Intl.DateTimeFormat>();
function fmt(name: string, options: Intl.DateTimeFormatOptions) {
  const key = `${locale()} ${name}`;
  let f = cache.get(key);
  if (!f) cache.set(key, (f = new Intl.DateTimeFormat(locale(), options)));
  return f;
}
const time = { format: (d: Date) => fmt('time', { hour: '2-digit', minute: '2-digit' }).format(d) };
const weekday = { format: (d: Date) => fmt('weekday', { weekday: 'long' }).format(d) };
const shortWeekday = { format: (d: Date) => fmt('shortWeekday', { weekday: 'short' }).format(d) };
const dayMonth = { format: (d: Date) => fmt('dayMonth', { day: 'numeric', month: 'short' }).format(d) };
const fullDate = { format: (d: Date) => fmt('fullDate', { day: 'numeric', month: 'long', year: 'numeric' }).format(d) };

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function daysAgo(d: Date) {
  return Math.round((startOfDay(new Date()) - startOfDay(d)) / 86_400_000);
}

export function formatTime(iso: string) {
  return time.format(new Date(iso));
}

/** Short stamp for the conversation list. */
export function formatListStamp(iso: string) {
  const d = new Date(iso);
  const ago = daysAgo(d);
  if (ago === 0) return time.format(d);
  if (ago === 1) return tr('Yesterday');
  if (ago < 7) return shortWeekday.format(d);
  return dayMonth.format(d);
}

/** Separator between days in a chat. */
export function formatDayLabel(iso: string) {
  const d = new Date(iso);
  const ago = daysAgo(d);
  if (ago === 0) return tr('Today');
  if (ago === 1) return tr('Yesterday');
  if (ago < 7) return weekday.format(d);
  return fullDate.format(d);
}

export function isSameDay(a: string, b: string) {
  return startOfDay(new Date(a)) === startOfDay(new Date(b));
}

/** Empty when the person hides it. */
export function lastSeen(p: Profile) {
  return p.hide_last_seen ? '' : formatLastSeen(p.last_seen_at);
}

export function formatLastSeen(iso: string) {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return tr('last seen just now');
  if (mins < 60) return tr('last seen {0} min ago', mins);
  const ago = daysAgo(new Date(iso));
  if (ago === 0) return tr('last seen today at {0}', formatTime(iso));
  if (ago === 1) return tr('last seen yesterday at {0}', formatTime(iso));
  return tr('last seen {0}', dayMonth.format(new Date(iso)));
}

export function formatBytes(n: number | null) {
  if (n == null) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function isImage(type: string | null) {
  return !!type && /^image\/(png|jpe?g|gif|webp|avif|bmp|svg\+xml)$/.test(type);
}

/** The other person in a DM. */
export function otherMember(c: Conversation, me: string) {
  return c.members.find((m) => m.user_id !== me) ?? null;
}

export function conversationName(c: Conversation, me: string) {
  if (c.is_group) return c.title ?? tr('Group');
  return otherMember(c, me)?.profile?.display_name ?? tr('Deleted user');
}

/** Game cards carry an English text written by the server. */
function gameLine(body: string) {
  let m = /^🎮 Let's play (.+)$/.exec(body);
  if (m) return `🎮 ${tr('Let’s play {0}', tr(m[1]))}`;
  m = /^🎮 (.+): game (\d) of best of (\d)$/.exec(body);
  return m ? `🎮 ${tr(m[1])}: ${tr('game {0} of best of {1}', m[2], m[3])}` : body;
}

/** One-line summary of a message for previews and notifications. */
export function messagePreview(m: Message) {
  if (m.deleted_at) return tr('Message deleted');
  if (m.game_id && m.body) return gameLine(m.body);
  if (m.body) return m.body.replace(/\s+/g, ' ');
  if (m.attachment_name) return `${isImage(m.attachment_type) ? '📷' : '📎'} ${m.attachment_name}`;
  return '';
}

export function displayName(p: Profile | null | undefined) {
  return p?.display_name ?? tr('Deleted user');
}

/** Storage keys must be plain; keep the extension, drop anything odd. */
export function safeFileName(name: string) {
  const cleaned = name.normalize('NFKD').replace(/[^\w.\-]+/g, '_').replace(/_+/g, '_');
  return cleaned.slice(-100) || 'file';
}
