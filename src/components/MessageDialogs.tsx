import { useMemo, useState } from 'react';
import { Check, CheckCheck, LoaderCircle, Search, SendHorizontal } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { errorMessage } from '../lib/errors';
import { attachmentBlob, keepMedia } from '../lib/storage';
import { conversationName, displayName, formatDayLabel, formatTime, otherMember, safeFileName } from '../lib/format';
import { tr } from '../lib/i18n';
import type { Conversation, Message } from '../lib/types';
import { useMe } from '../auth/AuthProvider';
import { useChat } from '../chat/ChatProvider';
import { Avatar } from './Avatar';
import { Modal } from './Modal';
import { useToast } from './Toast';

const MAX_FORWARD = 5;

async function forwardTo(conv: string, m: Message, file: Blob | null) {
  const id = crypto.randomUUID();
  let path: string | null = null;
  if (file) {
    path = `${conv}/${id}/${safeFileName(m.attachment_name ?? 'file')}`;
    const { error } = await supabase.storage.from('attachments').upload(path, file, { contentType: m.attachment_type ?? 'application/octet-stream' });
    if (error) throw error;
    void keepMedia(path, file);
  }
  const { error } = await supabase.from('messages').insert({
    id, conversation_id: conv, body: m.body, attachment_path: path,
    attachment_name: file ? m.attachment_name : null,
    attachment_type: file ? m.attachment_type : null,
    attachment_size: file ? m.attachment_size : null,
  });
  if (error) throw error;
}

/** Send a copy of a message to up to five other chats. */
export function ForwardDialog({ m, onClose }: { m: Message; onClose: () => void }) {
  const { id: me } = useMe();
  const { conversations, blocked } = useChat();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const list = useMemo(() => conversations
    .filter((c) => c.id !== m.conversation_id)
    .filter((c) => c.is_group || (otherMember(c, me) && !blocked.has(otherMember(c, me)!.user_id)))
    .filter((c) => conversationName(c, me).toLowerCase().includes(q.trim().toLowerCase())), [conversations, blocked, me, q, m.conversation_id]);

  async function send() {
    setBusy(true);
    try {
      let file: Blob | null = null;
      if (m.attachment_path) {
        const b = await attachmentBlob(m.attachment_path, m.created_at);
        if (!(b instanceof Blob)) throw new Error(tr('That file is no longer available.'));
        file = b;
      }
      for (const c of picked) await forwardTo(c, m, file);
      toast(tr('Forwarded'), 'success');
      onClose();
    } catch (e) {
      toast(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <Modal title={tr('Forward to…')} onClose={onClose} footer={(
      <button className="btn-primary" disabled={!picked.length || busy} onClick={send}>
        {busy ? <LoaderCircle className="size-4 animate-spin" /> : <SendHorizontal className="size-4" />}
        {picked.length > 1 ? tr('Send to {0} chats', picked.length) : tr('Send')}
      </button>
    )}>
      <div className="relative mb-2">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
        <input className="input pl-9" placeholder={tr('Search chats')} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {list.length === 0 && <p className="py-6 text-center text-sm text-zinc-500">{tr('No other chats found.')}</p>}
      <ul className="space-y-0.5">
        {list.map((c) => {
          const other = c.is_group ? null : otherMember(c, me);
          const on = picked.includes(c.id);
          return (
            <li key={c.id}>
              <button
                onClick={() => setPicked((p) => (on ? p.filter((x) => x !== c.id) : p.length < MAX_FORWARD ? [...p, c.id] : p))}
                aria-pressed={on}
                className={`flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left ${on ? 'bg-brand-50 dark:bg-brand-950' : 'hover:bg-zinc-50 dark:hover:bg-zinc-800'}`}
              >
                <Avatar name={conversationName(c, me)} seed={other?.user_id ?? c.id} path={other?.profile?.avatar_path} group={c.is_group} size="sm" />
                <span className="flex-1 truncate text-sm font-medium">{conversationName(c, me)}</span>
                {on && <Check className="size-5 text-brand-700 dark:text-brand-400" />}
              </button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}

/** When it was sent and, for my own messages, who has read it. */
export function MessageInfo({ m, conv, onClose }: { m: Message; conv: Conversation; onClose: () => void }) {
  const { id: me } = useMe();
  const others = conv.members.filter((x) => x.user_id !== me);
  const at = Date.parse(m.created_at);
  const read = others.filter((x) => Date.parse(x.last_read_at) >= at);
  const unread = others.filter((x) => Date.parse(x.last_read_at) < at);
  const when = (iso: string) => `${formatDayLabel(iso)}, ${formatTime(iso)}`;
  const people = (list: typeof others) => (
    <ul className="space-y-2">
      {list.map((x) => (
        <li key={x.user_id} className="flex items-center gap-3 text-sm">
          <Avatar name={displayName(x.profile)} seed={x.user_id} path={x.profile?.avatar_path} size="sm" />{displayName(x.profile)}
        </li>
      ))}
    </ul>
  );
  return (
    <Modal title={tr('Message info')} onClose={onClose}>
      <dl className="space-y-1 text-sm">
        <div className="flex justify-between gap-4"><dt className="text-zinc-500">{tr('Sent')}</dt><dd>{when(m.created_at)}</dd></div>
        {m.edited_at && <div className="flex justify-between gap-4"><dt className="text-zinc-500">{tr('Edited')}</dt><dd>{when(m.edited_at)}</dd></div>}
      </dl>
      {m.sender_id === me && (
        <div className="mt-5 space-y-5">
          {read.length > 0 && <section><h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-zinc-500"><CheckCheck className="size-4 text-sky-500" />{tr('Read by')}</h4>{people(read)}</section>}
          {unread.length > 0 && <section><h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-zinc-500"><Check className="size-4" />{tr('Not read yet')}</h4>{people(unread)}</section>}
        </div>
      )}
    </Modal>
  );
}
