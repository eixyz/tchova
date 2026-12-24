import type { Conversation, Message, Profile } from './types';

const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'long' });
const shortWeekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const dayMonth = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const fullDate = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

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
  if (ago === 1) return 'Yesterday';
  if (ago < 7) return shortWeekday.format(d);
  return dayMonth.format(d);
}

/** Separator between days in a chat. */
export function formatDayLabel(iso: string) {
  const d = new Date(iso);
  const ago = daysAgo(d);
  if (ago === 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  if (ago < 7) return weekday.format(d);
  return fullDate.format(d);
}

export function isSameDay(a: string, b: string) {
  return startOfDay(new Date(a)) === startOfDay(new Date(b));
}

export function formatLastSeen(iso: string) {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return 'last seen just now';
  if (mins < 60) return `last seen ${mins} min ago`;
  const ago = daysAgo(new Date(iso));
  if (ago === 0) return `last seen today at ${formatTime(iso)}`;
  if (ago === 1) return `last seen yesterday at ${formatTime(iso)}`;
  return `last seen ${dayMonth.format(new Date(iso))}`;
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
  if (c.is_group) return c.title ?? 'Group';
  return otherMember(c, me)?.profile?.display_name ?? 'Deleted user';
}

/** One-line summary of a message for previews and notifications. */
export function messagePreview(m: Message) {
  if (m.deleted_at) return 'Message deleted';
  if (m.body) return m.body.replace(/\s+/g, ' ');
  if (m.attachment_name) return `${isImage(m.attachment_type) ? '📷' : '📎'} ${m.attachment_name}`;
  return '';
}

export function displayName(p: Profile | null | undefined) {
  return p?.display_name ?? 'Deleted user';
}

/** Storage keys must be plain; keep the extension, drop anything odd. */
export function safeFileName(name: string) {
  const cleaned = name.normalize('NFKD').replace(/[^\w.\-]+/g, '_').replace(/_+/g, '_');
  return cleaned.slice(-100) || 'file';
}
