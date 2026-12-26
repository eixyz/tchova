import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Copy, Download, Flag, Forward, Info, Pencil, Plus, Reply, Trash2 } from 'lucide-react';
import type { LocalMessage } from '../lib/types';
import { messagePreview } from '../lib/format';
import { isNative } from '../lib/platform';
import { tr } from '../lib/i18n';
import { QUICK_REACTIONS, useReactions } from '../chat/reactions';
import { EmojiPicker } from './EmojiPicker';

export type MessageAction = 'reply' | 'copy' | 'forward' | 'save' | 'edit' | 'info' | 'delete' | 'report';

/**
 * Everything you can do with a message: a sheet at the bottom on phones, a
 * menu next to the bubble on larger screens.
 */
export function MessageMenu({ m, mine, anchor, me, onReact, onAction, onClose }: {
  m: LocalMessage;
  mine: boolean;
  anchor: DOMRect;
  me: string;
  onReact: (emoji: string) => void;
  onAction: (a: MessageAction) => void;
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [picking, setPicking] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [wide] = useState(() => window.matchMedia('(min-width: 640px)').matches);
  const myReaction = useReactions(m.id).find((r) => r.user_id === me)?.emoji;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCloseRef.current(); };
    document.addEventListener('keydown', onKey);
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    return () => { document.removeEventListener('keydown', onKey); previous?.focus?.({ preventScroll: true }); };
  }, []);

  useLayoutEffect(() => {
    if (!wide || !panel.current) return;
    const { width, height } = panel.current.getBoundingClientRect();
    const left = mine ? anchor.right - width : anchor.left;
    const below = anchor.bottom + 6;
    const top = below + height < innerHeight - 8 ? below : Math.max(8, Math.min(anchor.top - height - 6, innerHeight - height - 8));
    setPos({ top, left: Math.max(8, Math.min(left, innerWidth - width - 8)) });
  }, [wide, anchor, mine, picking]);

  const game = !!m.game_id;
  const items: [MessageAction, string, ReactNode, boolean?][] = [
    ['reply', tr('Reply'), <Reply />],
    ...(!game && m.body ? [['copy', tr('Copy text'), <Copy />] as [MessageAction, string, ReactNode]] : []),
    ...(!game ? [['forward', tr('Forward'), <Forward />] as [MessageAction, string, ReactNode]] : []),
    ...(m.attachment_path && !isNative ? [['save', tr('Save to device'), <Download />] as [MessageAction, string, ReactNode]] : []),
    ...(mine && m.body && !game ? [['edit', tr('Edit'), <Pencil />] as [MessageAction, string, ReactNode]] : []),
    ['info', tr('Info'), <Info />],
    ...(mine
      ? [['delete', tr('Delete for everyone'), <Trash2 />, true] as [MessageAction, string, ReactNode, boolean]]
      : m.sender_id ? [['report', tr('Report'), <Flag />, true] as [MessageAction, string, ReactNode, boolean]] : []),
  ];

  return createPortal(
    <div
      className={`fixed inset-0 z-40 animate-fade-in ${wide ? '' : 'flex items-end bg-black/40'}`}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={tr('Message options')}
        style={wide ? { position: 'fixed', top: pos?.top ?? 0, left: pos?.left ?? 0, visibility: pos ? 'visible' : 'hidden' } : undefined}
        className={`animate-pop bg-white shadow-xl dark:bg-zinc-900 ${
          wide ? 'w-80 rounded-2xl border border-zinc-200 p-2 dark:border-zinc-700' : 'w-full rounded-t-2xl px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]'
        }`}
      >
        {!wide && (
          <p className="mb-2 truncate border-l-2 border-brand-500 pl-2 text-sm text-zinc-500">{messagePreview(m)}</p>
        )}
        {!game && (picking ? (
          <EmojiPicker onPick={onReact} onClose={() => setPicking(false)} />
        ) : (
          <div className="mb-1 flex items-center justify-between rounded-full bg-zinc-100 p-1 dark:bg-zinc-800">
            {QUICK_REACTIONS.map((e) => (
              <button key={e} type="button" aria-label={tr('React {0}', e)} aria-pressed={myReaction === e} onClick={() => onReact(e)}
                className={`flex size-10 items-center justify-center rounded-full text-2xl transition active:scale-90 sm:size-9 sm:text-xl ${myReaction === e ? 'bg-brand-200 dark:bg-brand-800' : 'hover:bg-white dark:hover:bg-zinc-700'}`}>
                {e}
              </button>
            ))}
            <button type="button" onClick={() => setPicking(true)} aria-label={tr('More emoji')} title={tr('More emoji')}
              className="flex size-10 items-center justify-center rounded-full bg-white text-zinc-600 sm:size-9 dark:bg-zinc-700 dark:text-zinc-200">
              <Plus className="size-5" />
            </button>
          </div>
        ))}
        {!picking && (
          <div role="menu">
            {items.map(([action, label, icon, danger]) => (
              <button key={action} type="button" role="menuitem" onClick={() => onAction(action)}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[15px] hover:bg-zinc-100 sm:py-2 sm:text-sm dark:hover:bg-zinc-800 [&_svg]:size-5 [&_svg]:shrink-0 ${
                  danger ? 'text-red-600 dark:text-red-400' : '[&_svg]:text-zinc-500'
                }`}>
                {icon}{label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
