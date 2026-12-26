import { useEffect, useState } from 'react';
import { Bell, Download, LoaderCircle, Share, SquarePlus } from 'lucide-react';
import { APP_NAME } from '../lib/config';
import { errorMessage } from '../lib/errors';
import { disablePush, enablePush, isIos, isStandalone, pushSupported, pushWanted } from '../lib/push';
import { canInstall, install, onInstallChange } from '../lib/install';
import { isNative } from '../lib/platform';
import { nativePushAvailable, registerNativePush, unregisterNativePush } from '../lib/nativePush';
import { useNavigate } from 'react-router';
import { useToast } from './Toast';
import { Switch } from './Switch';
import { tr } from '../lib/i18n';

/**
 * Push notifications when the browser supports them (even with the app
 * closed); otherwise the older "while this tab is open" notifications.
 */
export function NotificationsSection() {
  if (isNative) return <NativeNotifications />;
  return <WebNotifications />;
}

function NativeNotifications() {
  const toast = useToast();
  const navigate = useNavigate();
  const [on, setOn] = useState(() => localStorage.getItem('push') === 'on');
  const [busy, setBusy] = useState(false);

  if (!nativePushAvailable()) {
    return <p className="flex gap-3 text-sm text-zinc-600 dark:text-zinc-400"><Bell className="size-5 shrink-0 text-zinc-500" />{' '}{tr('Notifications come with the next app update.')}</p>;
  }

  async function toggle() {
    setBusy(true);
    try {
      if (on) {
        await unregisterNativePush();
        localStorage.setItem('push', 'off');
        setOn(false);
      } else if (await registerNativePush((url) => navigate(url))) {
        localStorage.setItem('push', 'on');
        setOn(true);
      } else {
        toast(tr('Notifications are blocked. Allow them in Android settings → Apps → Tchova.'));
      }
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <label className="flex cursor-pointer items-center gap-3">
      <Bell className="size-5 text-zinc-500" />
      <span className="flex-1 text-sm">
        {tr('Notifications on this phone')}
        <span className="block text-xs text-zinc-500">{tr('New messages, even when')}{' '}{APP_NAME}{' '}{tr('is closed.')}</span>
      </span>
      {busy && <LoaderCircle className="size-4 animate-spin text-zinc-400" />}
      <Switch checked={on} onChange={toggle} label={tr('Notifications on this phone')} />
    </label>
  );
}

function WebNotifications() {
  const toast = useToast();
  const push = pushSupported();
  const granted = () => 'Notification' in window && Notification.permission === 'granted';
  const [on, setOn] = useState(() => granted() && (push ? pushWanted() : localStorage.getItem('notify') === 'on'));
  const [busy, setBusy] = useState(false);

  async function toggle() {
    setBusy(true);
    try {
      if (push) {
        if (on) await disablePush();
        else await enablePush();
      } else if (on) {
        localStorage.setItem('notify', 'off');
      } else {
        if (!('Notification' in window)) throw new Error(tr('This browser does not support notifications.'));
        if (await Notification.requestPermission() !== 'granted') {
          throw new Error(tr('Notifications are blocked. Allow them in the browser’s site settings.'));
        }
        localStorage.setItem('notify', 'on');
      }
      setOn(!on);
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  // iPhone Safari only allows notifications for apps added to the Home Screen.
  if (isIos() && !isStandalone()) {
    return (
      <p className="flex gap-3 text-sm text-zinc-600 dark:text-zinc-400">
        <Bell className="size-5 shrink-0 text-zinc-500" />
        <span>{tr('On iPhone, add')}{' '}{APP_NAME}{' '}{tr('to your Home Screen first (see “Install the app” below), then open it from there to turn on notifications.')}</span>
      </p>
    );
  }

  return (
    <label className="flex cursor-pointer items-center gap-3">
      <Bell className="size-5 text-zinc-500" />
      <span className="flex-1 text-sm">
        {tr('Notifications on this device')}
        <span className="block text-xs text-zinc-500">
          {push
            ? tr('New messages, even when {0} is closed.', APP_NAME)
            : tr('New messages while this tab is open in the background.')}
        </span>
      </span>
      {busy && <LoaderCircle className="size-4 animate-spin text-zinc-400" />}
      <Switch checked={on} onChange={toggle} label={tr('Notifications on this device')} />
    </label>
  );
}

/** Install button (Chrome, Edge, Android) or Home Screen steps (iPhone). Hidden once installed. */
export function InstallSection({ wrap }: { wrap: (body: React.ReactNode) => React.ReactNode }) {
  const [available, setAvailable] = useState(canInstall);
  useEffect(() => onInstallChange(() => setAvailable(canInstall())), []);

  if (isNative || isStandalone()) return null;

  if (isIos()) {
    return wrap(
      <ol className="space-y-2 text-sm text-zinc-600 dark:text-zinc-400">
        <li className="flex items-center gap-2">{tr('1. In Safari, tap')}{' '}<Share className="size-4" aria-label={tr('Share')} />{' '}{tr('Share.')}</li>
        <li className="flex items-center gap-2">{tr('2. Choose')}{' '}<SquarePlus className="size-4" />{' '}{tr('“Add to Home Screen”.')}</li>
        <li>{tr('3. Open')}{' '}{APP_NAME}{' '}{tr('from the new icon.')}</li>
      </ol>,
    );
  }

  if (!available) return null;

  return wrap(
    <div className="flex items-center gap-3">
      <p className="flex-1 text-sm text-zinc-600 dark:text-zinc-400">
        {tr('Open')}{' '}{APP_NAME}{' '}{tr('from your home screen or desktop like any other app.')}
      </p>
      <button className="btn-secondary" onClick={() => install()}>
        <Download className="size-4" />{' '}{tr('Install')}
      </button>
    </div>,
  );
}
