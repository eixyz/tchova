import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ImagePlus, LoaderCircle, Palette, SendHorizontal, Trash2, X } from 'lucide-react';
import { useMe } from '../auth/AuthProvider';
import { postStatus, STATUS_BG } from '../chat/status';
import { errorMessage } from '../lib/errors';
import { tr } from '../lib/i18n';
import { useToast } from './Toast';

/** Full screen: a text on a colour, or a photo with a caption. */
export function StatusComposer({ onClose }: { onClose: () => void }) {
  const { id: me } = useMe();
  const toast = useToast();
  const [text, setText] = useState('');
  const [bg, setBg] = useState(() => Math.floor(Math.random() * STATUS_BG.length));
  const [photo, setPhoto] = useState<File | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (!photo) return setUrl(null);
    const u = URL.createObjectURL(photo);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [photo]);

  async function post() {
    setBusy(true);
    try {
      await postStatus(me, { body: text, bg, photo });
      toast(tr('Status posted. It disappears after 24 hours.'), 'success');
      onClose();
    } catch (e) {
      toast(errorMessage(e));
      setBusy(false);
    }
  }

  const round = 'flex size-11 items-center justify-center rounded-full bg-black/25 text-white hover:bg-black/40';
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={tr('New status')}
      className={`fixed inset-0 z-40 flex animate-fade-in flex-col pt-[env(safe-area-inset-top)] pb-[max(env(safe-area-inset-bottom),var(--keyboard,0px))] ${photo ? 'bg-black' : `bg-gradient-to-br ${STATUS_BG[bg]}`}`}>
      <div className="flex items-center gap-2 p-3">
        <button className={round} onClick={onClose} aria-label={tr('Close')}><X className="size-5" /></button>
        <span className="flex-1" />
        {photo
          ? <button className={round} onClick={() => setPhoto(null)} aria-label={tr('Remove photo')}><Trash2 className="size-5" /></button>
          : <button className={round} onClick={() => setBg((bg + 1) % STATUS_BG.length)} aria-label={tr('Change colour')} title={tr('Change colour')}><Palette className="size-5" /></button>}
        <button className={round} onClick={() => file.current?.click()} aria-label={tr('Choose a photo')} title={tr('Choose a photo')}><ImagePlus className="size-5" /></button>
        <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) setPhoto(f); e.target.value = ''; }} />
      </div>

      {photo ? (
        <div className="flex min-h-0 flex-1 items-center justify-center p-2">{url && <img src={url} alt="" className="max-h-full max-w-full object-contain" />}</div>
      ) : (
        <div className="flex min-h-0 flex-1 items-center justify-center p-6">
          <textarea
            autoFocus value={text} maxLength={500} rows={5} onChange={(e) => setText(e.target.value)} placeholder={tr('What’s on your mind?')}
            className="scroll-thin w-full max-w-lg resize-none bg-transparent text-center text-2xl leading-snug font-semibold text-white outline-none placeholder:text-white/60"
          />
        </div>
      )}

      <div className="mx-auto flex w-full max-w-lg items-center gap-2 p-3">
        {photo ? (
          <input value={text} maxLength={500} onChange={(e) => setText(e.target.value)} placeholder={tr('Add a caption…')}
            className="min-w-0 flex-1 rounded-full bg-white/15 px-4 py-2.5 text-white outline-none placeholder:text-white/60" />
        ) : (
          <p className="flex-1 text-sm text-white/80">{tr('Seen by the people you chat with and your groups, for 24 hours.')}</p>
        )}
        <button onClick={post} disabled={busy || (!photo && !text.trim())} aria-label={tr('Post status')}
          className="flex size-12 shrink-0 items-center justify-center rounded-full bg-white text-brand-800 disabled:opacity-40">
          {busy ? <LoaderCircle className="size-5 animate-spin" /> : <SendHorizontal className="size-5" />}
        </button>
      </div>
    </div>,
    document.body,
  );
}
