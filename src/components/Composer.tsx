import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, FileText, Gamepad2, Paperclip, Pencil, Reply, SendHorizontal, Smile, X } from 'lucide-react';
import { MAX_ATTACHMENT_BYTES, MAX_MESSAGE_LENGTH } from '../lib/config';
import { formatBytes, isImage, messagePreview } from '../lib/format';
import type { Message } from '../lib/types';
import { useToast } from './Toast';
import { shrinkImage } from '../lib/storage';
import { EmojiPicker } from './EmojiPicker';
import { tr } from '../lib/i18n';

// Unsent text per chat, kept while switching between chats.
const drafts = new Map<string, string>();

type Props = {
  conversationId: string;
  replyTo: Message | null;
  replyToName: string;
  editing: Message | null;
  file: File | null;
  setFile: (f: File | null) => void;
  onCancel: () => void;
  onSend: (body: string, file: File | null) => void;
  onSaveEdit: (id: string, body: string) => void;
  onEditLast: () => void;
  onTyping: () => void;
  onStopTyping: () => void;
  onPlay: () => void;
  /** Sending is not possible (blocked): show this instead of the box. */
  lockedReason?: string | null;
};

export function Composer(p: Props) {
  const [text, setText] = useState(() => drafts.get(p.conversationId) ?? '');
  const area = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const [emojiOpen, setEmojiOpen] = useState(false);

  /** Put the emoji where the cursor is (or at the end). */
  function insertEmoji(e: string) {
    const el = area.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const next = text.slice(0, start) + e + text.slice(end);
    setText(next);
    if (!p.editing) drafts.set(p.conversationId, next);
    requestAnimationFrame(() => {
      if (!el) return;
      const pos = start + e.length;
      el.setSelectionRange(pos, pos);
      // On phones keep the keyboard down while picking several.
      if (window.matchMedia('(pointer: fine)').matches) el.focus();
    });
  }

  // Switching into / out of edit mode swaps the text.
  useEffect(() => {
    if (p.editing) setText(p.editing.body ?? '');
    else setText(drafts.get(p.conversationId) ?? '');
    area.current?.focus();
  }, [p.editing, p.conversationId]);

  useEffect(() => {
    if (p.replyTo) area.current?.focus();
  }, [p.replyTo]);

  // Grow with the content, up to about 7 lines.
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [text]);

  const previewUrl = useObjectUrl(p.file && isImage(p.file.type) ? p.file : null);
  const tooLong = text.length > MAX_MESSAGE_LENGTH;
  const canSend = !tooLong && (text.trim().length > 0 || (!!p.file && !p.editing));

  async function pickFile(picked: File | undefined | null) {
    if (!picked) return;
    // Photos are made smaller first, so a big camera photo still fits.
    const f = await shrinkImage(picked);
    if (f.size > MAX_ATTACHMENT_BYTES) {
      toast(tr('Files can be up to {0}. That one is {1}.', formatBytes(MAX_ATTACHMENT_BYTES), formatBytes(f.size)));
      return;
    }
    p.setFile(f);
    area.current?.focus();
  }

  function submit() {
    if (!canSend) return;
    if (p.editing) {
      p.onSaveEdit(p.editing.id, text);
    } else {
      p.onSend(text, p.file);
      drafts.delete(p.conversationId);
    }
    setText('');
    p.onStopTyping();
  }

  if (p.lockedReason) {
    return (
      <div className="border-t border-zinc-200 bg-zinc-50 px-4 pt-3 pb-3 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900">
        {p.lockedReason}
      </div>
    );
  }

  return (
    <div className="border-t border-zinc-200 bg-white px-3 pt-2 pb-2 dark:border-zinc-800 dark:bg-zinc-950">
      {(p.replyTo || p.editing) && (
        <div className="mb-2 flex items-center gap-3 rounded-lg bg-zinc-100 px-3 py-2 dark:bg-zinc-900">
          {p.editing ? <Pencil className="size-4 shrink-0 text-brand-600" /> : <Reply className="size-4 shrink-0 text-brand-600" />}
          <div className="min-w-0 flex-1 border-l-2 border-brand-500 pl-2">
            <div className="text-xs font-semibold text-brand-700 dark:text-brand-400">
              {p.editing ? tr('Edit message') : tr('Replying to {0}', p.replyToName)}
            </div>
            <div className="truncate text-sm text-zinc-600 dark:text-zinc-400">
              {messagePreview((p.editing ?? p.replyTo)!)}
            </div>
          </div>
          <button className="icon-btn size-7" onClick={p.onCancel} aria-label={tr('Cancel')}>
            <X className="size-4" />
          </button>
        </div>
      )}

      {p.file && !p.editing && (
        <div className="mb-2 flex items-center gap-3 rounded-lg bg-zinc-100 p-2 dark:bg-zinc-900">
          {previewUrl ? (
            <img src={previewUrl} alt="" className="size-12 rounded-md object-cover" />
          ) : (
            <span className="flex size-12 items-center justify-center rounded-md bg-brand-100 text-brand-700 dark:bg-brand-950 dark:text-brand-300">
              <FileText className="size-5" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium">{p.file.name}</div>
            <div className="text-xs text-zinc-500">{formatBytes(p.file.size)}</div>
          </div>
          <button className="icon-btn size-7" onClick={() => p.setFile(null)} aria-label={tr('Remove attachment')}>
            <X className="size-4" />
          </button>
        </div>
      )}

      {emojiOpen && <EmojiPicker onPick={insertEmoji} onClose={() => setEmojiOpen(false)} />}

      <div className="flex items-end gap-1.5">
        {!p.editing && (
          <>
            <button className="icon-btn mb-0.5" onClick={() => fileInput.current?.click()} aria-label={tr('Attach a file')} title={tr('Attach a file')}>
              <Paperclip className="size-5" />
            </button>
            <button className="icon-btn mb-0.5 -ml-1.5" onClick={p.onPlay} aria-label={tr('Play a game')} title={tr('Play a game')}>
              <Gamepad2 className="size-5" />
            </button>
            <input
              ref={fileInput}
              type="file"
              hidden
              onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ''; }}
            />
          </>
        )}

        <div className="relative flex-1">
          <textarea
            ref={area}
            rows={1}
            value={text}
            placeholder={p.editing ? tr('Edit your message') : tr('Message')}
            aria-label={tr('Message')}
            onChange={(e) => {
              setText(e.target.value);
              if (!p.editing) {
                drafts.set(p.conversationId, e.target.value);
                if (e.target.value) p.onTyping();
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              } else if (e.key === 'Escape' && (p.editing || p.replyTo)) {
                e.preventDefault();
                p.onCancel();
              } else if (e.key === 'ArrowUp' && !text && !p.editing && !p.file) {
                e.preventDefault();
                p.onEditLast();
              }
            }}
            onPaste={(e) => {
              const f = e.clipboardData.files?.[0];
              if (f && !p.editing) {
                e.preventDefault();
                pickFile(f);
              }
            }}
            onFocus={() => { if (!window.matchMedia('(pointer: fine)').matches) setEmojiOpen(false); }}
            className="scroll-thin block w-full resize-none rounded-2xl border border-transparent bg-zinc-100 py-2.5 pr-10 pl-4 text-[15px] leading-snug placeholder:text-zinc-500 focus:border-brand-500 focus:bg-white focus:outline-none dark:bg-zinc-900 dark:focus:bg-zinc-900"
          />
          <button
            type="button"
            className={`icon-btn absolute right-1 bottom-1 size-8 ${emojiOpen ? 'text-brand-700 dark:text-brand-400' : ''}`}
            onClick={() => setEmojiOpen((v) => !v)}
            aria-label={tr('Emoji')} aria-expanded={emojiOpen} title={tr('Emoji')}
          >
            <Smile className="size-5" />
          </button>
          {text.length > MAX_MESSAGE_LENGTH - 200 && (
            <span className={`absolute right-3 -top-5 text-xs ${tooLong ? 'text-red-600' : 'text-zinc-500'}`}>
              {text.length}/{MAX_MESSAGE_LENGTH}
            </span>
          )}
        </div>

        <button
          onClick={submit}
          disabled={!canSend}
          aria-label={p.editing ? tr('Save') : tr('Send')}
          title={p.editing ? tr('Save') : tr('Send')}
          className="mb-0.5 flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-700 text-white transition hover:bg-brand-800 disabled:bg-zinc-200 disabled:text-zinc-400 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-600"
        >
          {p.editing ? <Check className="size-5" /> : <SendHorizontal className="size-5" />}
        </button>
      </div>
    </div>
  );
}

function useObjectUrl(file: File | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return url;
}
