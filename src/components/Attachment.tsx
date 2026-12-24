import { useEffect, useState } from 'react';
import { Download, FileText } from 'lucide-react';
import { signedAttachmentUrl } from '../lib/storage';
import { formatBytes, isImage } from '../lib/format';
import type { LocalMessage } from '../lib/types';

/** Image preview or file card for a message's attachment. */
export function Attachment({ m, mine }: { m: LocalMessage; mine: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (m.localFile) {
      const objectUrl = URL.createObjectURL(m.localFile);
      setUrl(objectUrl);
      return () => URL.revokeObjectURL(objectUrl);
    }
    if (!m.attachment_path) return;
    let cancelled = false;
    signedAttachmentUrl(m.attachment_path).then((u) => {
      if (cancelled) return;
      if (u) setUrl(u);
      else setFailed(true);
    });
    return () => { cancelled = true; };
  }, [m.attachment_path, m.localFile]);

  if (isImage(m.attachment_type)) {
    return (
      <a
        href={url ?? undefined}
        target="_blank"
        rel="noreferrer"
        className="block overflow-hidden rounded-xl"
        aria-label={`Open image ${m.attachment_name ?? ''}`}
      >
        {url && !failed && (
          <img
            src={url}
            alt={m.attachment_name ?? ''}
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
            className={`max-h-80 w-full max-w-72 object-cover ${loaded ? '' : 'hidden'}`}
          />
        )}
        {(!loaded || failed) && (
          // Holds the space while the image loads, so the bubble doesn't jump.
          <span className={`flex h-48 w-64 max-w-full items-center justify-center text-xs ${failed ? '' : 'animate-pulse'} ${mine ? 'bg-brand-800 text-white/80' : 'bg-zinc-200 text-zinc-500 dark:bg-zinc-700'}`}>
            {failed ? 'Image unavailable' : ''}
          </span>
        )}
      </a>
    );
  }

  return (
    <a
      href={url ?? undefined}
      download={m.attachment_name ?? true}
      target="_blank"
      rel="noreferrer"
      className={`flex min-w-52 items-center gap-3 rounded-xl px-3 py-2.5 ${
        mine ? 'bg-black/15 hover:bg-black/25' : 'bg-white/70 hover:bg-white dark:bg-black/20 dark:hover:bg-black/30'
      }`}
    >
      <span className={`flex size-10 shrink-0 items-center justify-center rounded-lg ${mine ? 'bg-white/20' : 'bg-brand-100 text-brand-700 dark:bg-brand-950 dark:text-brand-300'}`}>
        <FileText className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{m.attachment_name}</span>
        <span className={`block text-xs ${mine ? 'text-white/75' : 'text-zinc-500'}`}>{formatBytes(m.attachment_size)}</span>
      </span>
      {url && <Download className="size-4 shrink-0 opacity-70" />}
    </a>
  );
}
