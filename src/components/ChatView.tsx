import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowDown, ArrowLeft, LoaderCircle, MessageCircle, Upload } from 'lucide-react';
import { useMe } from '../auth/AuthProvider';
import { useChat } from '../chat/ChatProvider';
import { useMessages } from '../chat/useMessages';
import { react } from '../chat/reactions';
import { useTyping } from '../chat/useTyping';
import { MAX_ATTACHMENT_BYTES } from '../lib/config';
import { conversationName, displayName, formatBytes, formatDayLabel, lastSeen, isSameDay, otherMember } from '../lib/format';
import type { Conversation, LocalMessage, Message } from '../lib/types';
import { Avatar } from './Avatar';
import { Composer } from './Composer';
import { ConversationInfo } from './ConversationInfo';
import { MessageBubble } from './MessageBubble';
import { MessageMenu, type MessageAction } from './MessageMenu';
import { ForwardDialog, MessageInfo } from './MessageDialogs';
import { attachmentBlob } from '../lib/storage';
import { ConfirmModal } from './Modal';
import { useToast } from './Toast';
import { errorMessage } from '../lib/errors';
import { ReportDialog } from './SafetyDialogs';
import { NewGameDialog } from '../games/NewGameDialog';
import { tr } from '../lib/i18n';

const GROUP_GAP_MS = 5 * 60 * 1000;

export function ChatView() {
  const { conversationId } = useParams();
  const { conversations, loading } = useChat();
  const conv = conversations.find((c) => c.id === conversationId);

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <LoaderCircle className="size-6 animate-spin text-zinc-400" />
      </div>
    );
  }
  if (!conv) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-zinc-500">{tr('This chat doesn’t exist or you’re no longer a member.')}</p>
        <Link to="/" className="btn-secondary">{tr('Back to chats')}</Link>
      </div>
    );
  }
  return <ChatRoom key={conv.id} conv={conv} />;
}

function ChatRoom({ conv }: { conv: Conversation }) {
  const { id: me } = useMe();
  const { online, setActiveId, markRead, blocked } = useChat();
  const toast = useToast();
  const { messages, loading, loadingOlder, hasMore, error, loadOlder, send, retry, discard, edit, remove, findMessage } = useMessages(conv.id);
  const { typingIds, notifyTyping, stopTyping } = useTyping(conv.id);

  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [menu, setMenu] = useState<{ m: LocalMessage; anchor: DOMRect } | null>(null);
  const [forwarding, setForwarding] = useState<Message | null>(null);
  const [infoFor, setInfoFor] = useState<Message | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<Message | null>(null);
  const [showInfo, setShowInfo] = useState(false);
  const [reporting, setReporting] = useState<Message | null>(null);
  const [playing, setPlaying] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const [unseen, setUnseen] = useState(0);

  const scroller = useRef<HTMLDivElement>(null);
  const membersById = useMemo(() => new Map(conv.members.map((m) => [m.user_id, m])), [conv.members]);
  const nameOf = useCallback(
    (id: string) => (id === me ? tr('You') : displayName(membersById.get(id)?.profile).split(' ')[0]),
    [me, membersById],
  );
  // Where "New messages" goes: my read position when the chat was opened.
  const [readMarker] = useState(() => membersById.get(me)?.last_read_at ?? null);

  // ------------------------------------------------------------ active chat + read receipts

  useEffect(() => {
    setActiveId(conv.id);
    return () => setActiveId(null);
  }, [conv.id, setActiveId]);

  useEffect(() => {
    const mark = () => { if (document.visibilityState === 'visible') markRead(conv.id); };
    mark();
    document.addEventListener('visibilitychange', mark);
    window.addEventListener('focus', mark);
    return () => {
      document.removeEventListener('visibilitychange', mark);
      window.removeEventListener('focus', mark);
    };
  }, [conv.id, markRead, messages.length]);

  // ------------------------------------------------------------ scrolling
  // The list uses flex-col-reverse: scrollTop is 0 at the bottom and negative
  // going up, so new messages stay in view and older pages load without jumping.

  const lastCount = useRef(0);
  useEffect(() => {
    const added = messages.length - lastCount.current;
    const last = messages[messages.length - 1];
    if (lastCount.current > 0 && added > 0 && !atBottom && last && last.sender_id !== me) {
      setUnseen((n) => n + added);
    }
    lastCount.current = messages.length;
  }, [messages, atBottom, me]);

  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const bottom = el.scrollTop > -80;
    setAtBottom(bottom);
    if (bottom) setUnseen(0);
    const fromTop = el.scrollHeight - el.clientHeight + el.scrollTop;
    if (fromTop < 300 && hasMore && !loadingOlder) loadOlder();
  }, [hasMore, loadingOlder, loadOlder]);

  const scrollToBottom = useCallback((smooth = true) => {
    scroller.current?.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' });
    setUnseen(0);
  }, []);

  // If the first page does not fill the screen, keep loading.
  useEffect(() => {
    const el = scroller.current;
    if (el && !loading && hasMore && !loadingOlder && el.scrollHeight <= el.clientHeight) loadOlder();
  }, [loading, hasMore, loadingOlder, loadOlder, messages.length]);

  const jumpTo = useCallback((id: string) => {
    const el = document.getElementById(`msg-${id}`);
    if (!el) {
      toast(tr('That message is further back. Scroll up to load it.'));
      return;
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightId(null);
    requestAnimationFrame(() => setHighlightId(id));
  }, [toast]);

  // ------------------------------------------------------------ actions

  const handleSend = useCallback((body: string, f: File | null) => {
    send({ body, file: f, replyTo: replyTo?.id });
    setReplyTo(null);
    setFile(null);
    scrollToBottom(false);
  }, [send, replyTo, scrollToBottom]);

  const handleEditLast = useCallback(() => {
    const last = [...messages].reverse().find((m) => m.sender_id === me && !m.deleted_at && !m.pending && m.body);
    if (last) { setReplyTo(null); setEditing(last); }
  }, [messages, me]);

  const onMenu = useCallback((m: LocalMessage, bubble: HTMLElement) => {
    navigator.vibrate?.(10);
    setMenu({ m, anchor: bubble.getBoundingClientRect() });
  }, []);
  const onReact = useCallback(async (messageId: string, emoji: string) => {
    setMenu(null);
    const err = await react(messageId, me, emoji);
    if (err) toast(errorMessage(err));
  }, [me, toast]);
  async function onAction(action: MessageAction, m: LocalMessage) {
    setMenu(null);
    switch (action) {
      case 'reply': setEditing(null); setReplyTo(m); break;
      case 'edit': setReplyTo(null); setEditing(m); break;
      case 'delete': setToDelete(m); break;
      case 'report': setReporting(m); break;
      case 'forward': setForwarding(m); break;
      case 'info': setInfoFor(m); break;
      case 'copy': navigator.clipboard.writeText(m.body ?? '').then(() => toast(tr('Copied'), 'success'), () => toast(tr('Could not copy'))); break;
      case 'save': {
        const b = m.attachment_path ? await attachmentBlob(m.attachment_path, m.created_at) : null;
        if (!(b instanceof Blob)) { toast(tr('That file is no longer available.')); break; }
        const url = URL.createObjectURL(b);
        Object.assign(document.createElement('a'), { href: url, download: m.attachment_name ?? 'file' }).click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      }
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (!f) return;
    if (f.size > MAX_ATTACHMENT_BYTES) {
      toast(tr('Files can be up to {0}. That one is {1}.', formatBytes(MAX_ATTACHMENT_BYTES), formatBytes(f.size)));
      return;
    }
    setEditing(null);
    setFile(f);
  }

  // ------------------------------------------------------------ header text

  const other = conv.is_group ? null : otherMember(conv, me);
  const name = conversationName(conv, me);
  const typingNames = typingIds.map((id) => displayName(membersById.get(id)?.profile).split(' ')[0]);
  let subtitle: string;
  if (typingNames.length > 0) {
    subtitle = conv.is_group
      ? typingNames.length === 1 ? tr('{0} is typing…', typingNames[0])
        : tr(typingNames.length > 2 ? '{0} and others are typing…' : '{0} are typing…', typingNames.slice(0, 2).join(', '))
      : tr('typing…');
  } else if (conv.is_group) {
    subtitle = conv.members
      .map((m) => (m.user_id === me ? tr('You') : displayName(m.profile).split(' ')[0]))
      .sort((a, b) => (a === tr('You') ? 1 : b === tr('You') ? -1 : a.localeCompare(b)))
      .join(', ');
  } else if (other && online.has(other.user_id)) {
    subtitle = tr('online');
  } else {
    subtitle = other?.profile ? lastSeen(other.profile) : '';
  }

  // ------------------------------------------------------------ receipts

  const receiptFor = useCallback((m: LocalMessage): 'sent' | 'read' | null => {
    if (m.sender_id !== me || m.pending) return null;
    const others = conv.members.filter((x) => x.user_id !== me);
    if (others.length === 0) return 'sent';
    const t = Date.parse(m.created_at);
    return others.every((x) => Date.parse(x.last_read_at) >= t) ? 'read' : 'sent';
  }, [conv.members, me]);

  // Decided once, from the first page: messages that arrive while the chat is
  // open are not "new" in this sense.
  const [firstUnreadId, setFirstUnreadId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (loading || firstUnreadId !== undefined) return;
    const first = readMarker
      ? messages.find((m) => !m.pending && m.sender_id !== me && m.created_at > readMarker)
      : undefined;
    setFirstUnreadId(first?.id ?? null);
  }, [loading, messages, readMarker, me, firstUnreadId]);

  // ------------------------------------------------------------ render

  return (
    <section
      className="relative flex h-full min-w-0 flex-1 flex-col"
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }}
      onDrop={onDrop}
    >
      <header className="flex items-center gap-2 border-b border-zinc-200 bg-white/90 px-2 py-2 backdrop-blur md:px-4 dark:border-zinc-800 dark:bg-zinc-950/90">
        <Link to="/" className="icon-btn md:hidden" aria-label={tr('Back to chats')}>
          <ArrowLeft className="size-5" />
        </Link>
        <button className="flex min-w-0 flex-1 items-center gap-3 rounded-lg p-1 text-left" onClick={() => setShowInfo(true)}>
          <Avatar
            name={name}
            seed={other?.user_id ?? conv.id}
            path={other?.profile?.avatar_path}
            group={conv.is_group}
            online={!!other && online.has(other.user_id)}
            size="sm"
          />
          <span className="min-w-0">
            <span className="block truncate font-semibold">{name}</span>
            <span className={`block truncate text-xs ${typingNames.length || subtitle === tr('online') ? 'text-brand-700 dark:text-brand-400' : 'text-zinc-500'}`}>
              {subtitle}
            </span>
          </span>
        </button>
      </header>

      <div
        ref={scroller}
        onScroll={onScroll}
        className="scroll-thin flex flex-1 flex-col-reverse overflow-y-auto overscroll-contain bg-[#edf3ef] px-3 pt-10 pb-3 md:px-6 dark:bg-zinc-950"
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col">
          {loading ? (
            <div className="flex justify-center py-10"><LoaderCircle className="size-6 animate-spin text-zinc-400" /></div>
          ) : error ? (
            <p className="py-10 text-center text-sm text-red-600">{error}</p>
          ) : (
            <>
              {loadingOlder && <div className="flex justify-center py-3"><LoaderCircle className="size-5 animate-spin text-zinc-400" /></div>}
              {!hasMore && <ChatStart conv={conv} name={name} empty={messages.length === 0} />}

              {messages.map((m, i) => {
                const prev = messages[i - 1];
                const next = messages[i + 1];
                const newDay = !prev || !isSameDay(prev.created_at, m.created_at);
                const sameRunAsPrev = !!prev && !newDay && prev.sender_id === m.sender_id
                  && Date.parse(m.created_at) - Date.parse(prev.created_at) < GROUP_GAP_MS && m.id !== firstUnreadId;
                const sameRunAsNext = !!next && isSameDay(next.created_at, m.created_at) && next.sender_id === m.sender_id
                  && Date.parse(next.created_at) - Date.parse(m.created_at) < GROUP_GAP_MS && next.id !== firstUnreadId;
                const replyTarget = m.reply_to_id ? findMessage(m.reply_to_id) : null;
                return (
                  <div key={m.id}>
                    {newDay && <DaySeparator label={formatDayLabel(m.created_at)} />}
                    {m.id === firstUnreadId && (
                      <div className="my-3 flex items-center gap-3 text-xs font-medium text-brand-700 dark:text-brand-400">
                        <span className="h-px flex-1 bg-brand-200 dark:bg-brand-900" />{tr('New messages')}<span className="h-px flex-1 bg-brand-200 dark:bg-brand-900" />
                      </div>
                    )}
                    <MessageBubble
                      m={m}
                      mine={m.sender_id === me}
                      sender={membersById.get(m.sender_id ?? '')?.profile}
                      showName={!sameRunAsPrev}
                      showAvatar={!sameRunAsNext}
                      isGroup={conv.is_group}
                      replyTarget={replyTarget}
                      replyTargetName={replyTarget ? (replyTarget.sender_id === me ? tr('You') : displayName(membersById.get(replyTarget.sender_id ?? '')?.profile)) : ''}
                      receipt={receiptFor(m)}
                      selected={menu?.m.id === m.id}
                      highlighted={highlightId === m.id}
                      onMenu={onMenu}
                      onRetry={retry}
                      onDiscard={discard}
                      onJump={jumpTo}
                      onReact={onReact}
                      me={me}
                      nameOf={nameOf}
                      hiddenByBlock={conv.is_group && !!m.sender_id && blocked.has(m.sender_id)}
                    />
                  </div>
                );
              })}

              {typingIds.length > 0 && (
                <div className="mt-2 flex items-center gap-2" aria-live="polite">
                  <span className="flex gap-1 rounded-2xl rounded-bl-md bg-white px-3.5 py-3 shadow-xs dark:bg-zinc-800">
                    {[0, 150, 300].map((d) => (
                      <span key={d} className="size-1.5 animate-bounce rounded-full bg-zinc-400" style={{ animationDelay: `${d}ms` }} />
                    ))}
                  </span>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {!atBottom && (
        <button
          onClick={() => scrollToBottom()}
          className="absolute right-4 bottom-24 flex size-10 animate-pop items-center justify-center rounded-full border border-zinc-200 bg-white shadow-lg hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800"
          aria-label={tr('Jump to latest messages')}
        >
          <ArrowDown className="size-5" />
          {unseen > 0 && (
            <span className="absolute -top-1.5 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-700 px-1 text-xs font-semibold text-white">
              {unseen}
            </span>
          )}
        </button>
      )}

      <Composer
        conversationId={conv.id}
        replyTo={replyTo}
        replyToName={replyTo ? (replyTo.sender_id === me ? tr('yourself') : displayName(membersById.get(replyTo.sender_id ?? '')?.profile)) : ''}
        editing={editing}
        file={file}
        setFile={setFile}
        onCancel={() => { setReplyTo(null); setEditing(null); }}
        onSend={handleSend}
        onSaveEdit={(id, body) => { edit(id, body); setEditing(null); }}
        onEditLast={handleEditLast}
        onTyping={notifyTyping}
        onStopTyping={stopTyping}
        onPlay={() => setPlaying(true)}
        lockedReason={other && blocked.has(other.user_id)
          ? tr('You blocked {0}. Unblock them in their contact info to send messages.', displayName(other.profile))
          : null}
      />

      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-20 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-brand-500 bg-brand-50/90 text-brand-800 dark:bg-brand-950/90 dark:text-brand-200">
          <Upload className="size-8" />
          <span className="font-medium">{tr('Drop to attach')}</span>
        </div>
      )}

      {showInfo && <ConversationInfo conv={conv} onClose={() => setShowInfo(false)} />}
      {playing && <NewGameDialog conv={conv} onClose={() => { setPlaying(false); scrollToBottom(false); }} />}
      {menu && (
        <MessageMenu m={menu.m} mine={menu.m.sender_id === me} anchor={menu.anchor} me={me}
          onReact={(e) => onReact(menu.m.id, e)} onAction={(a) => onAction(a, menu.m)} onClose={() => setMenu(null)} />
      )}
      {forwarding && <ForwardDialog m={forwarding} onClose={() => setForwarding(null)} />}
      {infoFor && <MessageInfo m={infoFor} conv={conv} onClose={() => setInfoFor(null)} />}
      {reporting && (
        <ReportDialog
          userId={reporting.sender_id}
          messageId={reporting.id}
          name={displayName(membersById.get(reporting.sender_id ?? '')?.profile)}
          onClose={() => setReporting(null)}
        />
      )}
      {toDelete && (
        <ConfirmModal
          title={tr('Delete message?')}
          text={tr('It will be replaced with “This message was deleted” for everyone in this chat.')}
          confirmLabel={tr('Delete')}
          danger
          onConfirm={() => remove(toDelete.id)}
          onClose={() => setToDelete(null)}
        />
      )}
    </section>
  );
}

function DaySeparator({ label }: { label: string }) {
  return (
    <div className="sticky top-0 z-[5] my-3 flex justify-center">
      <span className="rounded-full bg-white/90 px-3 py-1 text-xs font-medium text-zinc-600 shadow-sm ring-1 ring-zinc-200 backdrop-blur dark:bg-zinc-900/90 dark:text-zinc-400 dark:ring-zinc-800">
        {label}
      </span>
    </div>
  );
}

function ChatStart({ conv, name, empty }: { conv: Conversation; name: string; empty: boolean }) {
  return (
    <div className="flex flex-col items-center py-8 text-center">
      <span className="mb-3 flex size-12 items-center justify-center rounded-full bg-white text-brand-700 shadow-xs dark:bg-brand-950 dark:text-brand-300">
        <MessageCircle className="size-6" />
      </span>
      <p className="text-sm font-medium">
        {conv.is_group ? tr('You’re in “{0}”', name) : tr('This is the start of your chat with {0}', name)}
      </p>
      {empty && <p className="mt-1 text-sm text-zinc-500">{tr('Say hello 👋')}</p>}
    </div>
  );
}
