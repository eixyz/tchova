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

// ---------------------------------------------------------------- photos
/** Max side of a sent photo. A 4 MB phone photo ends up around 200–400 KB. */
const PHOTO_MAX_SIDE = 1600;

/**
 * Shrink a photo before sending: max 1600 px, WebP (JPEG where WebP can't be
 * made). GIFs keep their animation; anything we can't decode is sent as is.
 */
export async function shrinkImage(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp|heic|heif|bmp)$/i.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 400 * 1024) { bmp.close(); return file; }
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    const ctx = canvas.getContext('2d')!;
    const encode = (type: string, q: number) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, q));
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    let blob = await encode('image/webp', 0.8);
    if (!blob || blob.type !== 'image/webp') {
      // No WebP encoder (older Safari): JPEG on white, as JPEG has no transparency.
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      blob = await encode('image/jpeg', 0.82);
    }
    bmp.close();
    if (!blob || blob.size >= file.size) return file;
    const ext = blob.type === 'image/webp' ? '.webp' : '.jpg';
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + ext, { type: blob.type });
  } catch {
    return file;
  }
}

// ---------------------------------------------------------------- device copy
// The server keeps files for 30 days (see migration 20261227150000). Every
// file we send or open is also kept in Cache Storage on this device, which
// in the Android app is the phone's own storage, so it still opens later.
export const SERVER_KEEP_DAYS = 30;
const MEDIA_CACHE = 'tchova-media-v1';
const hasCache = typeof caches !== 'undefined';
const mediaKey = (path: string) => `/__media/${encodeURIComponent(path)}`;

export async function keepMedia(path: string, blob: Blob) {
  if (!hasCache) return;
  try {
    const c = await caches.open(MEDIA_CACHE);
    await c.put(mediaKey(path), new Response(blob, { headers: { 'content-type': blob.type || 'application/octet-stream' } }));
  } catch { /* storage full or blocked: the server copy still works */ }
}

export async function forgetMedia(path: string) {
  if (!hasCache) return;
  try { await (await caches.open(MEDIA_CACHE)).delete(mediaKey(path)); } catch { /* ignore */ }
}

async function cachedMedia(path: string): Promise<Blob | null> {
  if (!hasCache) return null;
  try {
    const r = await (await caches.open(MEDIA_CACHE)).match(mediaKey(path));
    return r ? await r.blob() : null;
  } catch { return null; }
}

/** How many files are kept on this device, and their size in bytes. */
export async function savedMedia(): Promise<{ files: number; bytes: number }> {
  if (!hasCache) return { files: 0, bytes: 0 };
  const c = await caches.open(MEDIA_CACHE);
  let files = 0, bytes = 0;
  for (const key of await c.keys()) {
    const r = await c.match(key);
    if (r) { files++; bytes += (await r.blob()).size; }
  }
  return { files, bytes };
}

export async function clearSavedMedia() {
  if (hasCache) await caches.delete(MEDIA_CACHE);
}

export const isPastServerKeep = (createdAt: string) =>
  Date.now() - new Date(createdAt).getTime() > SERVER_KEEP_DAYS * 86400_000;

/** The file as a Blob: from this device, else downloaded (and kept). */
export async function attachmentBlob(path: string, createdAt: string): Promise<Blob | 'expired' | null> {
  const local = await cachedMedia(path);
  if (local) return local;
  const url = await signedAttachmentUrl(path);
  if (url) {
    try {
      const r = await fetch(url);
      if (r.ok) {
        const blob = await r.blob();
        await keepMedia(path, blob);
        return blob;
      }
    } catch { /* offline */ }
  }
  return isPastServerKeep(createdAt) ? 'expired' : null;
}

/**
 * Once a day, download files of the last 30 days that this device doesn't
 * have yet, so chats you didn't open still keep their photos after the
 * server deletes them.
 */
export async function keepRecentMedia() {
  if (!hasCache) return;
  const KEY = 'media-sync';
  const last = Number(localStorage.getItem(KEY) ?? 0);
  if (Date.now() - last < 20 * 3600_000) return;
  localStorage.setItem(KEY, String(Date.now()));
  navigator.storage?.persist?.().catch(() => {});
  const since = new Date(Date.now() - SERVER_KEEP_DAYS * 86400_000).toISOString();
  const { data } = await supabase.from('messages')
    .select('attachment_path, created_at')
    .not('attachment_path', 'is', null).is('deleted_at', null).gt('created_at', since)
    .order('created_at', { ascending: false }).limit(300);
  for (const m of (data ?? []) as { attachment_path: string; created_at: string }[]) {
    if (await cachedMedia(m.attachment_path)) continue;
    await attachmentBlob(m.attachment_path, m.created_at);
  }
}
