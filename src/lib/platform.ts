import { Capacitor } from '@capacitor/core';

/** True inside the Android app (Capacitor), false in a browser. */
export const isNative = Capacitor.isNativePlatform();

/** Where links in emails and invites point. The app itself runs on https://localhost. */
export const SITE_URL = isNative ? 'https://tchova.eloviada.com' : window.location.origin;
