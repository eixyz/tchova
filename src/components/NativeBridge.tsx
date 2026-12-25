import { useEffect } from 'react';
import { isNative } from '../lib/platform';

/**
 * Android app glue:
 * - back button: close an open dialog, else go back, else close the app;
 * - keyboard: if it covers the page instead of shrinking it, publish its
 *   height as --keyboard so the layout (and dialogs) move up.
 */
export function NativeBridge() {
  useEffect(() => {
    if (!isNative) return;
    let remove: (() => void) | undefined;
    import('@capacitor/app').then(({ App }) =>
      App.addListener('backButton', ({ canGoBack }) => {
        if (document.querySelector('[role="dialog"]')) {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        } else if (canGoBack && window.location.pathname !== '/') window.history.back();
        else App.exitApp();
      }).then((h) => { remove = () => h.remove(); }));
    return () => remove?.();
  }, []);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!isNative || !vv) return;
    const update = () => {
      const covered = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      // Ignore small differences (toolbars, rounding).
      document.documentElement.style.setProperty('--keyboard', covered > 80 ? `${covered}px` : '0px');
    };
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    update();
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);
  return null;
}
