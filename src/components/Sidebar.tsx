import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Gamepad2, MessageSquarePlus, Search, Settings } from 'lucide-react';
import { useMe } from '../auth/AuthProvider';
import { useChat } from '../chat/ChatProvider';
import { APP_NAME } from '../lib/config';
import { conversationName, formatListStamp, messagePreview, otherMember } from '../lib/format';
import type { Conversation } from '../lib/types';
import { Avatar } from './Avatar';
import { NewChatDialog } from './NewChatDialog';
import { Logo } from './Logo';

export function Sidebar() {
  const { id: me, profile } = useMe();
  const { conversations, loading, online } = useChat();
  const { conversationId } = useParams();
  const [filter, setFilter] = useState('');
  const [newChat, setNewChat] = useState(false);

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return conversations
      // A DM someone opened but never wrote in only shows for the person who opened it.
      .filter((c) => c.is_group || c.lastMessage || c.created_by === me)
      .filter((c) => !q || conversationName(c, me).toLowerCase().includes(q));
  }, [conversations, filter, me]);

  return (
    <aside className="flex h-full flex-col">
      <header className="flex items-center gap-2 px-4 pt-4 pb-2">
        <h1 className="flex flex-1 items-center gap-2 text-xl font-bold tracking-tight"><Logo className="size-7" />{APP_NAME}</h1>
        <Link to="/games" className="icon-btn" aria-label="Games" title="Games">
          <Gamepad2 className="size-5" />
        </Link>
        <button className="icon-btn" onClick={() => setNewChat(true)} aria-label="New chat" title="New chat">
          <MessageSquarePlus className="size-5" />
        </button>
        <Link to="/settings" className="rounded-full" aria-label="Settings" title="Settings">
          {profile
            ? <Avatar name={profile.display_name} seed={profile.id} path={profile.avatar_path} size="sm" />
            : <Settings className="size-5" />}
        </Link>
      </header>

      {profile?.suspended_at && (
        <p role="status" className="mx-4 mb-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/50 dark:text-red-300">
          Your account is suspended. You can read your chats, but not send messages or start new ones.
        </p>
      )}

      <div className="px-4 pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
          <input
            className="input rounded-full border-transparent bg-zinc-100 pl-9 dark:border-transparent dark:bg-zinc-900"
            placeholder="Search chats"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
      </div>

      <nav className="scroll-thin flex-1 overflow-y-auto px-2 pb-4" aria-label="Conversations">
        {loading ? (
          <ListSkeleton />
        ) : visible.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-zinc-500">
            {filter ? 'No chats match your search.' : (
              <>
                <p className="mb-3">No conversations yet.</p>
                <button className="btn-primary" onClick={() => setNewChat(true)}>Start a chat</button>
              </>
            )}
          </div>
        ) : (
          <ul className="space-y-0.5">
            {visible.map((c) => (
              <li key={c.id}>
                <ConversationRow c={c} me={me} active={c.id === conversationId} online={online} />
              </li>
            ))}
          </ul>
        )}
      </nav>

      {newChat && <NewChatDialog onClose={() => setNewChat(false)} />}
    </aside>
  );
}

function ConversationRow({ c, me, active, online }: { c: Conversation; me: string; active: boolean; online: Set<string> }) {
  const other = c.is_group ? null : otherMember(c, me);
  const name = conversationName(c, me);
  const last = c.lastMessage;
  const senderPrefix = last && !last.deleted_at
    ? last.sender_id === me
      ? 'You: '
      : c.is_group
        ? `${c.members.find((m) => m.user_id === last.sender_id)?.profile?.display_name.split(' ')[0] ?? 'Someone'}: `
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
            {last ? senderPrefix + messagePreview(last) : c.is_group ? `${c.members.length} members` : 'Say hello 👋'}
          </span>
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
