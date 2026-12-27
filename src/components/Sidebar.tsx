import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { BellOff, Gamepad2, MessageSquarePlus, Plus, Search, Settings } from 'lucide-react';
import { useMe } from '../auth/AuthProvider';
import { useChat } from '../chat/ChatProvider';
import { APP_NAME } from '../lib/config';
import { conversationName, formatListStamp, messagePreview, otherMember } from '../lib/format';
import type { Conversation } from '../lib/types';
import { Avatar } from './Avatar';
import { NewChatDialog } from './NewChatDialog';
import { Logo } from './Logo';
import { StatusBar } from './StatusBar';
import { tr } from '../lib/i18n';

export function Sidebar() {
  const { id: me, profile } = useMe();
  const { conversations, loading, online, muted } = useChat();
  const { conversationId } = useParams();
  const [filter, setFilter] = useState('');
  const [newChat, setNewChat] = useState<null | 'direct' | 'group'>(null);
  const [show, setShow] = useState<'all' | 'unread' | 'groups'>('all');

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return conversations
      // A DM someone opened but never wrote in only shows for the person who opened it.
      .filter((c) => c.is_group || c.lastMessage || c.created_by === me)
      .filter((c) => show === 'all' || (show === 'groups' ? c.is_group : c.unread > 0 || c.id === conversationId))
      .filter((c) => !q || conversationName(c, me).toLowerCase().includes(q));
  }, [conversations, filter, me, show, conversationId]);

  return (
    <aside className="flex h-full flex-col">
      <header className="flex items-center gap-2 px-4 pt-4 pb-2">
        <h1 className="flex flex-1 items-center gap-2 text-xl font-bold tracking-tight"><Logo className="size-7" />{APP_NAME}</h1>
        <Link to="/games" className="icon-btn" aria-label={tr('Games')} title={tr('Games')}>
          <Gamepad2 className="size-5" />
        </Link>
        <button className="icon-btn" onClick={() => setNewChat(show === 'groups' ? 'group' : 'direct')} aria-label={tr('New chat')} title={tr('New chat')}>
          <MessageSquarePlus className="size-5" />
        </button>
        <Link to="/settings" className="rounded-full" aria-label={tr('Settings')} title={tr('Settings')}>
          {profile
            ? <Avatar name={profile.display_name} seed={profile.id} path={profile.avatar_path} size="sm" />
            : <Settings className="size-5" />}
        </Link>
      </header>

      {profile?.suspended_at && (
        <p role="status" className="mx-4 mb-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/50 dark:text-red-300">
          {tr('Your account is suspended. You can read your chats, but not send messages or start new ones.')}
        </p>
      )}

      <div className="px-4 pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
          <input
            className="input rounded-full border-transparent bg-zinc-100 pl-9 dark:border-transparent dark:bg-zinc-900"
            placeholder={tr('Search chats')}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
      </div>

      {!filter && <StatusBar />}

      <div className="flex items-center gap-1.5 px-4 pb-2" role="tablist" aria-label={tr('Show')}>
        {([['all', tr('All')], ['unread', tr('Unread')], ['groups', tr('Groups')]] as const).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={show === k} onClick={() => setShow(k)}
            className={`rounded-full px-3 py-1 text-xs font-medium ${show === k ? 'bg-brand-700 text-white' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800'}`}>
            {label}
          </button>
        ))}
        {show === 'groups' && (
          <button onClick={() => setNewChat('group')} className="ml-auto inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium text-brand-700 hover:underline dark:text-brand-400">
            <Plus className="size-3.5" />{tr('New group')}
          </button>
        )}
      </div>

      <nav className="scroll-thin flex-1 overflow-y-auto px-2 pb-4" aria-label={tr('Conversations')}>
        {loading ? (
          <ListSkeleton />
        ) : visible.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-zinc-500">
            {filter ? tr('No chats match your search.') : show === 'unread' ? tr('You have read everything.') : (
              <>
                <p className="mb-3">{show === 'groups' ? tr('You are not in any group yet.') : tr('No conversations yet.')}</p>
                <button className="btn-primary" onClick={() => setNewChat(show === 'groups' ? 'group' : 'direct')}>{show === 'groups' ? tr('New group') : tr('Start a chat')}</button>
              </>
            )}
          </div>
        ) : (
          <ul className="space-y-0.5">
            {visible.map((c) => (
              <li key={c.id}>
                <ConversationRow c={c} me={me} active={c.id === conversationId} online={online} muted={muted.has(c.id)} />
              </li>
            ))}
          </ul>
        )}
      </nav>

      {newChat && <NewChatDialog initialMode={newChat} onClose={() => setNewChat(null)} />}
    </aside>
  );
}

function ConversationRow({ c, me, active, online, muted }: { c: Conversation; me: string; active: boolean; online: Set<string>; muted: boolean }) {
  const other = c.is_group ? null : otherMember(c, me);
  const name = conversationName(c, me);
  const last = c.lastMessage;
  const senderPrefix = last && !last.deleted_at
    ? last.sender_id === me
      ? tr('You: ')
      : c.is_group
        ? `${c.members.find((m) => m.user_id === last.sender_id)?.profile?.display_name.split(' ')[0] ?? tr('Someone')}: `
        : ''
    : '';

  return (
    <Link
      to={`/c/${c.id}`}
      aria-current={active ? 'page' : undefined}
      className={`flex items-center gap-3 rounded-xl px-2 py-2.5 transition-colors ${
        active ? 'bg-brand-50 dark:bg-brand-950/60' : 'hover:bg-zinc-100 dark:hover:bg-zinc-900'
      }`}
    >
      <Avatar
        name={name}
        seed={other?.user_id ?? c.id}
        path={other?.profile?.avatar_path}
        group={c.is_group}
        online={!!other && online.has(other.user_id)}
      />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className={`flex-1 truncate ${c.unread ? 'font-semibold' : 'font-medium'}`}>{name}</span>
          {(c.last_message_at ?? c.created_at) && (
            <span className={`shrink-0 text-xs ${c.unread ? 'font-medium text-brand-700 dark:text-brand-400' : 'text-zinc-500'}`}>
              {formatListStamp(c.last_message_at ?? c.created_at)}
            </span>
          )}
        </span>
        <span className="flex items-center gap-2">
          <span className={`flex-1 truncate text-sm ${c.unread ? 'text-zinc-800 dark:text-zinc-200' : 'text-zinc-500'} ${last?.deleted_at ? 'italic' : ''}`}>
            {last ? senderPrefix + messagePreview(last) : c.is_group ? tr('{0} members', c.members.length) : tr('Say hello 👋')}
          </span>
          {muted && <BellOff className="size-3.5 shrink-0 text-zinc-400" aria-label={tr('Muted')} />}
          {c.unread > 0 && (
            <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-brand-700 px-1.5 text-xs font-semibold text-white">
              {c.unread > 99 ? '99+' : c.unread}
            </span>
          )}
        </span>
      </span>
    </Link>
  );
}

function ListSkeleton() {
  return (
    <ul className="space-y-1 px-2 py-1" aria-hidden>
      {Array.from({ length: 6 }, (_, i) => (
        <li key={i} className="flex animate-pulse items-center gap-3 py-2">
          <span className="size-11 rounded-full bg-zinc-200 dark:bg-zinc-800" />
          <span className="flex-1 space-y-2">
            <span className="block h-3 w-1/2 rounded bg-zinc-200 dark:bg-zinc-800" />
            <span className="block h-3 w-3/4 rounded bg-zinc-100 dark:bg-zinc-900" />
          </span>
        </li>
      ))}
    </ul>
  );
}
