import { useEffect } from 'react';
import { isNative } from '../lib/platform';

/** Android back button: go back in the app, or close it on the first screen. */
export function NativeBridge() {
  useEffect(() => {
    if (!isNative) return;
    let remove: (() => void) | undefined;
    import('@capacitor/app').then(({ App }) =>
      App.addListener('backButton', ({ canGoBack }) => {
        if (canGoBack && window.location.pathname !== '/') window.history.back();
        else App.exitApp();
      }).then((h) => { remove = () => h.remove(); }));
    return () => remove?.();
  }, []);
  return null;
}
