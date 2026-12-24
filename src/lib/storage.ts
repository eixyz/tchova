import { supabase } from './supabase';

export function avatarUrl(path: string | null | undefined) {
  if (!path) return null;
  return supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl;
}

// Signed URLs for private attachments, cached until shortly before expiry.
const SIGNED_TTL = 60 * 60; // seconds
const cache = new Map<string, { url: string; expires: number }>();
const inflight = new Map<string, Promise<string | null>>();

export function signedAttachmentUrl(path: string): Promise<string | null> {
  const hit = cache.get(path);
  if (hit && hit.expires > Date.now()) return Promise.resolve(hit.url);
  const running = inflight.get(path);
  if (running) return running;

  const p = supabase.storage
    .from('attachments')
    .createSignedUrl(path, SIGNED_TTL)
    .then(({ data, error }) => {
      inflight.delete(path);
      if (error || !data) return null;
      cache.set(path, { url: data.signedUrl, expires: Date.now() + (SIGNED_TTL - 300) * 1000 });
      return data.signedUrl;
    });
  inflight.set(path, p);
  return p;
}

/** Shrink an image to a square-ish avatar and re-encode as WebP. */
export async function resizeImage(file: File, size = 256): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.max(size / bitmap.width, size / bitmap.height);
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, (size - w) / 2, (size - h) / 2, w, h);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not process image'))), 'image/webp', 0.85));
}
