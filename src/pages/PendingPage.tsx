import { useEffect, useState, type FormEvent } from 'react';
import { Hourglass, LoaderCircle, LogOut, RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { errorMessage } from '../lib/errors';
import { APP_NAME } from '../lib/config';
import { useAuth } from '../auth/AuthProvider';
import { Logo } from '../components/Logo';
import { tr } from '../lib/i18n';

/** Accepts a code, a /join/CODE link or a ?invite=CODE link. */
const codeFrom = (text: string) =>
  (text.trim().split(/[/=]/).pop() ?? '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 32);

/** Shown to people who signed up without a code, until an admin approves them. */
export function PendingPage() {
  const { profile, refreshProfile } = useAuth();
  const [checking, setChecking] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Look again every 20 seconds and whenever the app comes back to the front.
  useEffect(() => {
    const t = setInterval(refreshProfile, 20_000);
    const onVisible = () => { if (document.visibilityState === 'visible') refreshProfile(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVisible); };
  }, [refreshProfile]);

  async function check() {
    setChecking(true);
    await refreshProfile();
    setChecking(false);
  }

  async function redeem(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const { error } = await supabase.rpc('redeem_invite', { code });
    setBusy(false);
    if (error) return setError(errorMessage(error));
    await refreshProfile();
  }

  return (
    <div className="flex min-h-full items-center justify-center bg-gradient-to-b from-brand-50 to-white px-4 py-10 dark:from-brand-950/40 dark:to-zinc-950">
      <div className="w-full max-w-sm text-center">
        <Logo className="mx-auto mb-3 size-14 rounded-[22%] shadow-lg shadow-black/20" />
        <h1 className="text-2xl font-bold tracking-tight">{APP_NAME}</h1>

        <div className="mt-8 space-y-4 rounded-2xl border border-zinc-200 bg-white p-6 text-left shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-start gap-3">
            <span className="rounded-full bg-accent-300/40 p-2 text-brand-800 dark:text-accent-300"><Hourglass className="size-5" /></span>
            <div>
              <h2 className="font-semibold">{tr('Waiting for approval')}</h2>
              <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                {tr('Thanks')}{profile ? `, ${profile.first_name ?? profile.display_name}` : ''}{tr('! An admin will look at your request. You can start chatting as soon as it is approved. This page checks by itself.')}
              </p>
            </div>
          </div>
          <button className="btn-secondary w-full" onClick={check} disabled={checking}>
            {checking ? <LoaderCircle className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}{' '}{tr('Check now')}
          </button>

          <form onSubmit={redeem} className="border-t border-zinc-200 pt-4 dark:border-zinc-800">
            <label className="label" htmlFor="late-code">{tr('Got an invite code or link from a friend?')}</label>
            <div className="flex gap-2">
              <input id="late-code" className="input font-mono tracking-wider uppercase" autoComplete="off" spellCheck={false}
                placeholder={tr('CODE or link')} value={code}
                onChange={(e) => setCode(codeFrom(e.target.value))} />
              <button className="btn-primary shrink-0" disabled={busy || code.length < 6}>
                {busy ? <LoaderCircle className="size-4 animate-spin" /> : tr('Use it')}
              </button>
            </div>
            <p className="mt-1 text-xs text-zinc-500">{tr('Paste the whole link or just the code at its end.')}</p>
            {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
          </form>
        </div>

        <button className="mt-6 inline-flex items-center gap-1.5 text-sm text-zinc-500 hover:underline" onClick={() => supabase.auth.signOut()}>
          <LogOut className="size-4" />{' '}{tr('Sign out')}
        </button>
      </div>
    </div>
  );
}
