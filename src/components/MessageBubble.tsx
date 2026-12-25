import { Fragment, memo, useState, type ReactNode } from 'react';
import { Ban, Check, CheckCheck, Clock, Copy, Flag, Pencil, Reply, RotateCw, Trash2, CircleAlert, X } from 'lucide-react';
import { formatTime, messagePreview } from '../lib/format';
import type { LocalMessage, Message, Profile } from '../lib/types';
import { Avatar } from './Avatar';
import { Attachment } from './Attachment';
import { GameCard } from '../games/GameCard';

const URL_RE = /(https?:\/\/[^\s<]+[^\s<.,:;"')\]!?])/g;
const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*\s*){1,3}$/u;

function Linkified({ text }: { text: string }) {
  const parts = text.split(URL_RE);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <a key={i} href={part} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2 break-all">
            {part}
          </a>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ))}
    </>
  );
}

type Props = {
  m: LocalMessage;
  mine: boolean;
  sender: Profile | null | undefined;
  /** First message in a run from the same person (groups show the name). */
  showName: boolean;
  /** Last message in a run (groups show the avatar next to it). */
  showAvatar: boolean;
  isGroup: boolean;
  replyTarget: Message | null;
  replyTargetName: string;
  receipt: 'sent' | 'read' | null;
  selected: boolean;
  highlighted: boolean;
  onSelect: (id: string | null) => void;
  onReply: (m: Message) => void;
  onEdit: (m: Message) => void;
  onDelete: (m: Message) => void;
  onRetry: (id: string) => void;
  onDiscard: (id: string) => void;
  onJump: (id: string) => void;
  onCopy: (text: string) => void;
  onReport: (m: Message) => void;
  /** From someone I blocked (groups): show a placeholder instead. */
  hiddenByBlock: boolean;
};

export const MessageBubble = memo(function MessageBubble(p: Props) {
  const { m, mine } = p;
  const [revealed, setRevealed] = useState(false);
  const deleted = !!m.deleted_at;
  const hidden = p.hiddenByBlock && !revealed && !deleted;
  const game = !deleted && !hidden && m.game_id ? m.game_id : null;
  const emojiOnly = !deleted && !hidden && !game && !m.attachment_name && !m.reply_to_id && !!m.body && EMOJI_ONLY.test(m.body.trim());
  const canAct = !deleted && !m.pending && !hidden;

  return (
    <div
      id={`msg-${m.id}`}
      className={`group flex items-end gap-2 rounded-lg ${mine ? 'flex-row-reverse' : ''} ${p.showName ? 'mt-3' : 'mt-0.5'} ${p.highlighted ? 'animate-flash' : ''}`}
    >
      {p.isGroup && !mine && (
        <span className="w-8 shrink-0">
          {p.showAvatar && <Avatar name={p.sender?.display_name ?? '?'} seed={m.sender_id ?? m.id} path={p.sender?.avatar_path} size="sm" />}
        </span>
      )}

      <div className={`relative flex max-w-[85%] flex-col sm:max-w-[70%] ${mine ? 'items-end' : 'items-start'}`}>
        {p.isGroup && !mine && p.showName && (
          <span className="mb-0.5 ml-3 text-xs font-medium text-zinc-500">{p.sender?.display_name ?? 'Deleted user'}</span>
        )}

        <div
          onClick={() => canAct && p.onSelect(p.selected ? null : m.id)}
          className={
            emojiOnly
              ? 'text-4xl leading-tight'
              : game
              ? `rounded-2xl bg-white p-2.5 shadow-sm ring-1 ring-black/5 dark:bg-zinc-900 dark:ring-white/10 ${mine ? 'rounded-br-md' : 'rounded-bl-md'}`
              : `rounded-2xl px-3 py-1.5 text-[15px] leading-snug shadow-xs ${
                  mine
                    ? 'rounded-br-md bg-brand-700 text-white'
                    : 'rounded-bl-md bg-white text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100'
                } ${m.attachment_name && !m.body ? 'p-1' : ''} ${m.pending === 'sending' ? 'opacity-70' : ''}`
          }
        >
          {p.replyTarget !== null || m.reply_to_id ? (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); if (m.reply_to_id) p.onJump(m.reply_to_id); }}
              className={`mb-1 block w-full rounded-lg border-l-4 px-2 py-1 text-left text-sm ${
                mine ? 'border-white/60 bg-black/15' : 'border-brand-500 bg-black/5 dark:bg-white/5'
              }`}
            >
              <span className={`block text-xs font-semibold ${mine ? 'text-white/90' : 'text-brand-700 dark:text-brand-400'}`}>
                {p.replyTarget ? p.replyTargetName : 'Reply'}
              </span>
              <span className={`line-clamp-2 ${mine ? 'text-white/80' : 'text-zinc-600 dark:text-zinc-400'}`}>
                {p.replyTarget ? messagePreview(p.replyTarget) : 'Original message unavailable'}
              </span>
            </button>
          ) : null}

          {deleted ? (
            <span className={`flex items-center gap-1.5 italic ${mine ? 'text-white/80' : 'text-zinc-500'}`}>
              <Trash2 className="size-3.5" /> This message was deleted
            </span>
          ) : hidden ? (
            <button type="button" onClick={(e) => { e.stopPropagation(); setRevealed(true); }} className="flex items-center gap-1.5 text-left text-zinc-500 italic">
              <Ban className="size-3.5" /> Message from someone you blocked · <span className="not-italic underline">Show</span>
            </button>
          ) : game ? (
            <GameCard gameId={game} conversationId={m.conversation_id} />
          ) : (
            <>
              {m.attachment_name && <Attachment m={m} mine={mine} />}
              {m.body && (
                <p className={`whitespace-pre-wrap break-words ${m.attachment_name ? 'px-2 pt-1.5 pb-0.5' : ''}`}>
                  <Linkified text={m.body} />
                </p>
              )}
            </>
          )}

          <span
            className={`mt-0.5 flex items-center justify-end gap-1 text-[11px] ${
              emojiOnly || game ? 'text-zinc-500' : mine ? 'text-white/75' : 'text-zinc-500'
            } ${m.attachment_name && !m.body ? 'px-2 pb-0.5' : ''}`}
          >
            {m.edited_at && !deleted && <span>edited</span>}
            <time dateTime={m.created_at}>{formatTime(m.created_at)}</time>
            {mine && !deleted && (
              m.pending === 'sending' ? <Clock className="size-3.5" aria-label="Sending" />
              : m.pending === 'failed' ? <CircleAlert className="size-3.5 text-red-300" aria-label="Not sent" />
              : p.receipt === 'read' ? <CheckCheck className="size-4 text-sky-300" aria-label="Read" />
              : <Check className="size-3.5" aria-label="Sent" />
            )}
          </span>
        </div>

        {m.pending === 'failed' && (
          <span className="mt-1 flex items-center gap-2 text-xs text-red-600 dark:text-red-400">
            Not sent
            <button onClick={() => p.onRetry(m.id)} className="inline-flex items-center gap-1 font-medium hover:underline">
              <RotateCw className="size-3" /> Retry
            </button>
            <button onClick={() => p.onDiscard(m.id)} className="inline-flex items-center gap-1 font-medium hover:underline">
              <X className="size-3" /> Discard
            </button>
          </span>
        )}

        {canAct && (
          <div
            className={`absolute -top-9 z-10 items-center gap-0.5 rounded-full border border-zinc-200 bg-white p-0.5 shadow-md dark:border-zinc-700 dark:bg-zinc-900 ${
              mine ? 'right-0' : 'left-0'
            } ${p.selected ? 'flex' : 'hidden md:group-hover:flex'}`}
          >
            <ActionButton label="Reply" onClick={() => p.onReply(m)}><Reply className="size-4" /></ActionButton>
            {m.body && !game && <ActionButton label="Copy" onClick={() => p.onCopy(m.body!)}><Copy className="size-4" /></ActionButton>}
            {mine && m.body && !game && <ActionButton label="Edit" onClick={() => p.onEdit(m)}><Pencil className="size-4" /></ActionButton>}
            {mine && <ActionButton label="Delete" onClick={() => p.onDelete(m)} danger><Trash2 className="size-4" /></ActionButton>}
            {!mine && m.sender_id && <ActionButton label="Report" onClick={() => p.onReport(m)} danger><Flag className="size-4" /></ActionButton>}
          </div>
        )}
      </div>
    </div>
  );
});

function ActionButton({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      className={`flex size-8 items-center justify-center rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 ${
        danger ? 'text-red-600 dark:text-red-400' : 'text-zinc-600 dark:text-zinc-300'
      }`}
    >
      {children}
    </button>
  );
}
