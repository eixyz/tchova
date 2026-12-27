// Web Push on this device. The browser subscription is stored in
// push_subscriptions; the database and the Worker deliver the notifications.
import { supabase } from './supabase';
import { isNative } from './platform';
import { unregisterNativePush } from './nativePush';

const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined;
const PREF = 'push';

export const isIos = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export const isStandalone = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

/** Push works here: a key is configured and the browser has the APIs (on iPhone only once installed). */
export const pushSupported = () =>
  !isNative && !!VAPID_PUBLIC_KEY && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export const pushWanted = () => localStorage.getItem(PREF) === 'on';

export function registerServiceWorker() {
  if (isNative || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js').catch((e) => console.error('service worker', e));
}

function keyBytes(b64url: string) {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64url.length % 4)) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

function sameKey(a: ArrayBuffer | null, b: Uint8Array) {
  if (!a || a.byteLength !== b.length) return false;
  const x = new Uint8Array(a);
  return x.every((v, i) => v === b[i]);
}

async function subscription(create: boolean) {
  const reg = await navigator.serviceWorker.ready;
  const key = keyBytes(VAPID_PUBLIC_KEY!);
  let sub = await reg.pushManager.getSubscription();
  // Made with an older key: replace it.
  if (sub && !sameKey(sub.options.applicationServerKey, key)) {
    await sub.unsubscribe();
    sub = null;
  }
  if (!sub && create) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  return sub;
}

async function save(sub: PushSubscription) {
  const { keys } = sub.toJSON();
  const { error } = await supabase.rpc('save_push_subscription', {
    endpoint: sub.endpoint, p256dh: keys?.p256dh ?? '', auth: keys?.auth ?? '',
  });
  if (error) throw error;
}

/** Asks permission and turns push on for the signed-in user on this device. */
export async function enablePush() {
  if (!pushSupported()) throw new Error('This browser cannot receive notifications.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notifications are blocked. Allow them in the browser’s site settings.');
  const sub = await subscription(true);
  if (!sub) throw new Error('Could not turn on notifications.');
  await save(sub);
  localStorage.setItem(PREF, 'on');
}

/** Turns push off on this device (the account stops sending here). */
export async function disablePush() {
  localStorage.removeItem(PREF);
  if (!pushSupported()) return;
  const sub = await subscription(false);
  if (!sub) return;
  await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
  await sub.unsubscribe().catch(() => undefined);
}

/** After sign-in: re-save the subscription (it may have changed or belong to another account). */
export async function syncPush() {
  if (!pushSupported() || !pushWanted()) return;
  if (Notification.permission !== 'granted') return localStorage.removeItem(PREF);
  try {
    const sub = await subscription(true);
    if (sub) await save(sub);
  } catch (e) {
    console.error('push sync', e);
  }
}

/** After signing out the other devices: they must not get notifications either. */
export async function forgetOtherDevices() {
  const token = localStorage.getItem('tchova.pushToken');
  const endpoint = pushSupported() ? (await subscription(false).catch(() => null))?.endpoint : undefined;
  const results = await Promise.all([
    supabase.from('native_push_tokens').delete().neq('token', isNative && token ? token : ''),
    supabase.from('push_subscriptions').delete().neq('endpoint', endpoint ?? ''),
  ]);
  const failed = results.find((r) => r.error);
  if (failed?.error) throw failed.error;
}

/** Call before signing out, so the next person on this device does not get your notifications. */
export async function forgetThisDevice() {
  if (isNative) return unregisterNativePush().catch((e) => console.error('push forget', e));
  try {
    if (pushSupported()) {
      const sub = await subscription(false);
      if (sub) await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
    }
  } catch (e) {
    console.error('push forget', e);
  }
}
