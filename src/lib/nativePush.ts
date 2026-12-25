// Push in the Android app through Firebase Cloud Messaging. Only active when
// the build has VITE_PUSH_ENABLED=true (android/app/google-services.json
// present): registering without Firebase crashes the app.
import { Capacitor } from '@capacitor/core';
import { supabase } from './supabase';

export const nativePushAvailable = () =>
  Capacitor.isNativePlatform() && import.meta.env.VITE_PUSH_ENABLED === 'true';

const TOKEN_KEY = 'tchova.pushToken';
let listenersAdded = false;

/** Asks permission (Android 13+), registers and stores the token for the signed-in user. */
export async function registerNativePush(onOpen: (path: string) => void) {
  if (!nativePushAvailable()) return false;
  const { PushNotifications } = await import('@capacitor/push-notifications');

  if (!listenersAdded) {
    listenersAdded = true;
    await PushNotifications.createChannel({
      id: 'messages', name: 'Messages', description: 'New messages', importance: 4, visibility: 0,
    }).catch(() => undefined);
    await PushNotifications.addListener('registration', async ({ value }) => {
      localStorage.setItem(TOKEN_KEY, value);
      const { error } = await supabase.rpc('save_native_push_token', { token: value, platform: Capacitor.getPlatform() });
      if (error) console.error('save_native_push_token', error.message);
    });
    await PushNotifications.addListener('registrationError', (e) => console.error('push registration', e));
    await PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
      const url = notification.data?.url;
      if (typeof url === 'string' && url.startsWith('/') && !url.startsWith('//')) onOpen(url);
    });
  }

  let perm = await PushNotifications.checkPermissions();
  if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') perm = await PushNotifications.requestPermissions();
  if (perm.receive !== 'granted') return false;
  await PushNotifications.register();
  return true;
}

/** Detaches this phone from the account (turning push off, or before signing out). */
export async function unregisterNativePush() {
  if (!nativePushAvailable()) return;
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) {
    await supabase.from('native_push_tokens').delete().eq('token', token);
    localStorage.removeItem(TOKEN_KEY);
  }
  const { PushNotifications } = await import('@capacitor/push-notifications');
  await PushNotifications.unregister().catch(() => undefined);
}
