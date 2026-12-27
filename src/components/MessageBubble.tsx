import { Fragment, memo, useRef, useState, type TouchEvent } from 'react';
import { Ban, Check, CheckCheck, CircleAlert, Clock, EllipsisVertical, RotateCw, Trash2, X } from 'lucide-react';
import { formatTime, messagePreview } from '../lib/format';
import type { LocalMessage, Message, Profile } from '../lib/types';
import { Avatar } from './Avatar';
import { Attachment } from './Attachment';
import { GameCard } from '../games/GameCard';
import { useReactions } from '../chat/reactions';
import { tr } from '../lib/i18n';

const URL_RE = /(https?:\/\/[^\s<]+[^\s<.,:;"')\]!?])/g;
const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*\s*){1,3}$/u;

function Linkified({ text }: { text: string }) {
  const parts = text.split(URL_RE);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <a key={i} href={part} target="_blank" onClick={(e) => e.stopPropagation()} rel="noreferrer noopener" className="underline underline-offset-2 break-all">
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
  /** Open the options for this message, next to its bubble. */
  onMenu: (m: LocalMessage, bubble: HTMLElement) => void;
  onRetry: (id: string) => void;
  onDiscard: (id: string) => void;
  onJump: (id: string) => void;
  onReact: (messageId: string, emoji: string) => void;
  me: string;
  nameOf: (userId: string) => string;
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
  const reactions = useReactions(m.id);
  const bubble = useRef<HTMLDivElement>(null);
  const press = useRef<{ timer?: ReturnType<typeof setTimeout>; opened: boolean }>({ opened: false });
  const openMenu = () => { if (canAct && bubble.current) p.onMenu(m, bubble.current); };
  // React events also arrive from dialogs opened by the bubble (photo, billiards): ignore those, and game boards.
  const inBubble = (t: EventTarget) => !!bubble.current?.contains(t as Node) && !(t as HTMLElement).closest('[data-board]');
  // Holding a finger on a message opens the menu too (photos and links open on tap).
  const touch = {
    onTouchStart: (e: TouchEvent) => {
      if (!inBubble(e.target)) return;
      press.current = { opened: false, timer: setTimeout(() => { press.current.opened = true; openMenu(); }, 450) };
    },
    onTouchMove: () => clearTimeout(press.current.timer),
    onTouchEnd: (e: TouchEvent) => { clearTimeout(press.current.timer); if (press.current.opened) e.preventDefault(); },
    onTouchCancel: () => clearTimeout(press.current.timer),
  };
  const counts = deleted ? [] : groupReactions(reactions);

  return (
    <div
      id={`msg-${m.id}`}
      className={`group flex items-end gap-2 rounded-lg ${mine ? 'flex-row-reverse' : ''} ${p.showName ? 'mt-3' : 'mt-0.5'} ${p.highlighted ? 'animate-flash' : p.selected ? 'bg-brand-500/15' : ''}`}
    >
      {p.isGroup && !mine && (
        <span className="w-8 shrink-0">
          {p.showAvatar && <Avatar name={p.sender?.display_name ?? '?'} seed={m.sender_id ?? m.id} path={p.sender?.avatar_path} size="sm" />}
        </span>
      )}

      <div className={`relative flex max-w-[85%] flex-col sm:max-w-[70%] ${mine ? 'items-end' : 'items-start'}`}>
        {p.isGroup && !mine && p.showName && (
          <span className="mb-0.5 ml-3 text-xs font-medium text-zinc-500">{p.sender?.display_name ?? tr('Deleted user')}</span>
        )}

        <div
          ref={bubble}
          {...(canAct ? touch : {})}
          onClick={(e) => { if (inBubble(e.target) && !window.getSelection()?.toString()) openMenu(); }}
          onContextMenu={(e) => { if (canAct && inBubble(e.target) && !(e.target as HTMLElement).closest('a')) { e.preventDefault(); clearTimeout(press.current.timer); openMenu(); } }}
          className={
            emojiOnly
              ? 'text-4xl leading-tight'
              : game
              ? `rounded-2xl bg-white p-2.5 shadow-sm ring-1 ring-black/5 dark:bg-zinc-900 dark:ring-white/10 ${mine ? 'rounded-br-md' : 'rounded-bl-md'}`
              : `rounded-2xl px-3 py-1.5 text-[length:var(--message-size,15px)] leading-snug shadow-xs ${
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
                {p.replyTarget ? p.replyTargetName : tr('Reply')}
              </span>
              <span className={`line-clamp-2 ${mine ? 'text-white/80' : 'text-zinc-600 dark:text-zinc-400'}`}>
                {p.replyTarget ? messagePreview(p.replyTarget) : tr('Original message unavailable')}
              </span>
            </button>
          ) : null}

          {deleted ? (
            <span className={`flex items-center gap-1.5 italic ${mine ? 'text-white/80' : 'text-zinc-500'}`}>
              <Trash2 className="size-3.5" />{' '}{tr('This message was deleted')}
            </span>
          ) : hidden ? (
            <button type="button" onClick={(e) => { e.stopPropagation(); setRevealed(true); }} className="flex items-center gap-1.5 text-left text-zinc-500 italic">
              <Ban className="size-3.5" />{' '}{tr('Message from someone you blocked ·')}{' '}<span className="not-italic underline">{tr('Show')}</span>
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
            {m.edited_at && !deleted && <span>{tr('edited')}</span>}
            <time dateTime={m.created_at}>{formatTime(m.created_at)}</time>
            {mine && !deleted && (
              m.pending === 'sending' ? <Clock className="size-3.5" aria-label={tr('Sending')} />
              : m.pending === 'failed' ? <CircleAlert className="size-3.5 text-red-300" aria-label={tr('Not sent')} />
              : p.receipt === 'read' ? <CheckCheck className="size-4 text-sky-300" aria-label={tr('Read')} />
              : <Check className="size-3.5" aria-label={tr('Sent')} />
            )}
          </span>
        </div>

        {canAct && (
          <button type="button" onClick={openMenu} aria-label={tr('Message options')} title={tr('Message options')}
            className={`icon-btn absolute top-1/2 size-8 -translate-y-1/2 opacity-0 max-md:hidden group-hover:opacity-100 focus-visible:opacity-100 ${mine ? 'right-full mr-1' : 'left-full ml-1'}`}>
            <EllipsisVertical className="size-4" />
          </button>
        )}

        {counts.length > 0 && (
          <div className={`relative z-[1] -mt-1.5 flex flex-wrap gap-1 ${mine ? 'mr-2 justify-end' : 'ml-2'}`}>
            {counts.map(({ emoji, users }) => {
              const mineToo = users.includes(p.me);
              return (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => p.onReact(m.id, emoji)}
                  title={users.map(p.nameOf).join(', ')}
                  aria-label={`${emoji} ${users.length}: ${users.map(p.nameOf).join(', ')}`}
                  className={`flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-xs leading-none shadow-xs ${
                    mineToo
                      ? 'border-brand-300 bg-brand-50 text-brand-800 dark:border-brand-700 dark:bg-brand-950 dark:text-brand-200'
                      : 'border-zinc-200 bg-white text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'
                  }`}
                >
                  <span className="text-sm">{emoji}</span>
                  {users.length > 1 && <span className="tabular-nums">{users.length}</span>}
                </button>
              );
            })}
          </div>
        )}

        {m.pending === 'failed' && (
          <span className="mt-1 flex items-center gap-2 text-xs text-red-600 dark:text-red-400">
            {tr('Not sent')}
            <button onClick={() => p.onRetry(m.id)} className="inline-flex items-center gap-1 font-medium hover:underline">
              <RotateCw className="size-3" />{' '}{tr('Retry')}
            </button>
            <button onClick={() => p.onDiscard(m.id)} className="inline-flex items-center gap-1 font-medium hover:underline">
              <X className="size-3" />{' '}{tr('Discard')}
            </button>
          </span>
        )}

      </div>
    </div>
  );
});

function groupReactions(list: { user_id: string; emoji: string }[]) {
  const map = new Map<string, string[]>();
  for (const r of list) map.set(r.emoji, [...(map.get(r.emoji) ?? []), r.user_id]);
  return [...map.entries()].map(([emoji, users]) => ({ emoji, users })).sort((a, b) => b.users.length - a.users.length);
}
