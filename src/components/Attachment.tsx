import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Capacitor } from '@capacitor/core';
import { Download, FileText, X } from 'lucide-react';
import { attachmentBlob, isPastServerKeep, signedAttachmentUrl } from '../lib/storage';
import { formatBytes, isImage } from '../lib/format';
import type { LocalMessage } from '../lib/types';
import { tr } from '../lib/i18n';

const native = Capacitor.isNativePlatform();

/**
 * Image preview or file card for a message's attachment. Photos come from
 * this device's copy when there is one (the server deletes files after 30
 * days); tapping a photo opens it full screen.
 */
export function Attachment({ m, mine }: { m: LocalMessage; mine: boolean }) {
  const image = isImage(m.attachment_type);
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'failed' | 'expired'>('loading');
  const [loaded, setLoaded] = useState(false);
  const [big, setBig] = useState(false);

  useEffect(() => {
    if (m.localFile) {
      const objectUrl = URL.createObjectURL(m.localFile);
      setUrl(objectUrl);
      setState('ok');
      return () => URL.revokeObjectURL(objectUrl);
    }
    if (!m.attachment_path) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    if (image) {
      attachmentBlob(m.attachment_path, m.created_at).then((b) => {
        if (cancelled) return;
        if (b instanceof Blob) { objectUrl = URL.createObjectURL(b); setUrl(objectUrl); setState('ok'); }
        else setState(b === 'expired' ? 'expired' : 'failed');
      });
    } else if (native) {
      // In the app, files open in the phone's browser from the server link.
      signedAttachmentUrl(m.attachment_path).then((u) => {
        if (cancelled) return;
        if (u && !isPastServerKeep(m.created_at)) { setUrl(u); setState('ok'); }
        else setState(isPastServerKeep(m.created_at) ? 'expired' : 'failed');
      });
    } else {
      setState('ok'); // fetched on click
    }
    return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [m.attachment_path, m.localFile, m.created_at, image]);

  if (image) {
    const placeholder = state !== 'ok' || !loaded;
    return (
      <>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); if (state === 'ok') setBig(true); }}
          className="block overflow-hidden rounded-xl"
          aria-label={tr('Open image {0}', m.attachment_name ?? '')}
        >
          {url && state === 'ok' && (
            <img
              src={url}
              alt={m.attachment_name ?? ''}
              onLoad={() => setLoaded(true)}
              onError={() => setState('failed')}
              className={`max-h-80 w-full max-w-72 object-cover ${loaded ? '' : 'hidden'}`}
            />
          )}
          {placeholder && (
            // Holds the space while the image loads, so the bubble doesn't jump.
            <span className={`flex h-48 w-64 max-w-full items-center justify-center px-4 text-center text-xs ${state === 'loading' || state === 'ok' ? 'animate-pulse' : ''} ${mine ? 'bg-brand-800 text-white/80' : 'bg-zinc-200 text-zinc-500 dark:bg-zinc-700 dark:text-zinc-300'}`}>
              {state === 'expired' ? tr('Photo no longer available (older than 30 days)') : state === 'failed' ? tr('Image unavailable') : ''}
            </span>
          )}
        </button>
        {big && url && createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-2" onClick={() => setBig(false)} role="dialog" aria-label={tr('Photo')}>
            <img src={url} alt={m.attachment_name ?? ''} className="max-h-full max-w-full object-contain" />
            <div className="absolute top-[max(0.75rem,env(safe-area-inset-top))] right-3 flex gap-2">
              {!native && (
                <a href={url} download={m.attachment_name ?? true} onClick={(e) => e.stopPropagation()}
                  className="flex size-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25" aria-label={tr('Save photo')}>
                  <Download className="size-5" />
                </a>
              )}
              <button className="flex size-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25" aria-label={tr('Close')}>
                <X className="size-5" />
              </button>
            </div>
          </div>,
          document.body,
        )}
      </>
    );
  }

  // Web: download from this device's copy, else from the server (and keep it).
  async function openOnWeb(e: React.MouseEvent) {
    if (native || m.localFile || !m.attachment_path) return;
    e.preventDefault();
    const b = await attachmentBlob(m.attachment_path, m.created_at);
    if (!(b instanceof Blob)) { setState(b === 'expired' ? 'expired' : 'failed'); return; }
    const u = URL.createObjectURL(b);
    const a = document.createElement('a');
    a.href = u;
    a.download = m.attachment_name ?? 'file';
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 10_000);
  }

  const gone = state === 'expired' || state === 'failed';
  return (
    <a
      href={native || m.localFile ? url ?? undefined : '#'}
      download={m.attachment_name ?? true}
      target="_blank"
      rel="noreferrer"
      onClick={openOnWeb}
      className={`flex min-w-52 items-center gap-3 rounded-xl px-3 py-2.5 ${
        mine ? 'bg-black/15 hover:bg-black/25' : 'bg-white/70 hover:bg-white dark:bg-black/20 dark:hover:bg-black/30'
      }`}
    >
      <span className={`flex size-10 shrink-0 items-center justify-center rounded-lg ${mine ? 'bg-white/20' : 'bg-brand-100 text-brand-700 dark:bg-brand-950 dark:text-brand-300'}`}>
        <FileText className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{m.attachment_name}</span>
        <span className={`block text-xs ${mine ? 'text-white/75' : 'text-zinc-500'}`}>
          {state === 'expired' ? tr('No longer available (older than 30 days)') : state === 'failed' ? tr('Unavailable') : formatBytes(m.attachment_size)}
        </span>
      </span>
      {!gone && <Download className="size-4 shrink-0 opacity-70" />}
    </a>
  );
}
