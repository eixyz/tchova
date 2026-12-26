import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Check, LoaderCircle, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { APP_NAME } from '../lib/config';
import { SITE_URL } from '../lib/platform';
import { errorMessage } from '../lib/errors';
import { Logo } from '../components/Logo';
import { tr } from '../lib/i18n';

type Mode = 'signin' | 'signup' | 'forgot';

export function AuthPage() {
  const [params] = useSearchParams();
  const inviteFromLink = (params.get('invite') ?? '').toUpperCase().replace(/[^A-Z0-9-]/g, '');
  const [mode, setMode] = useState<Mode>(inviteFromLink ? 'signup' : 'signin');
  const [invite, setInvite] = useState(inviteFromLink);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const nameStatus = useUsernameStatus(mode === 'signup' ? username : '');
  const inviteStatus = useInviteStatus(mode === 'signup' ? invite : '');
  const inviter = useInviterName(mode === 'signup' && inviteStatus === 'valid' ? invite : '');

  function switchTo(m: Mode) {
    setMode(m);
    setError(null);
    setNotice(null);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else if (mode === 'signup') {
        if (inviteStatus === 'invalid') throw new Error(tr('That invite code does not work. Fix it, or leave it empty to send a request instead.'));
        if (nameStatus !== 'available') throw new Error(tr('Choose an available username first.'));
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: {
              username: username.toLowerCase(),
              first_name: firstName.trim(),
              last_name: lastName.trim(),
              display_name: `${firstName.trim()} ${lastName.trim()}`.trim(),
              ...(invite ? { invite_code: invite } : {}),
            },
            emailRedirectTo: SITE_URL,
          },
        });
        if (error) throw error;
        if (!data.session) {
          setNotice(invite
            ? tr('Almost there: check your email and click the link to confirm your account.')
            : tr('Almost there: check your email and click the link to confirm your account. Then an admin approves your request, usually within a day.'));
        }
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${SITE_URL}/reset-password`,
        });
        if (error) throw error;
        setNotice(tr('If an account exists for that email, a reset link is on its way.'));
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-full items-center justify-center bg-gradient-to-b from-brand-50 to-white px-4 py-10 dark:from-brand-950/40 dark:to-zinc-950">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo className="mx-auto mb-3 size-14 rounded-[22%] shadow-lg shadow-black/20" />
          <h1 className="text-2xl font-bold tracking-tight">{APP_NAME}</h1>
          <p className="mt-1 text-sm text-zinc-500">
            {mode === 'signup' ? tr('Create your account') : mode === 'forgot' ? tr('Reset your password') : tr('Welcome back')}
          </p>
        </div>

        <form onSubmit={onSubmit} className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          {mode === 'signup' && (
            <>
              <div>
                {inviter && (
                  <p className="mb-3 rounded-xl bg-brand-50 px-3 py-2 text-sm text-brand-900 dark:bg-brand-950 dark:text-brand-100">
                    <b>{inviter}</b>{' '}{tr('invited you to')}{' '}{APP_NAME} 🎉
                  </p>
                )}
                <label className="label" htmlFor="invite">{tr('Invite code')}{' '}<span className="font-normal text-zinc-500">{tr('(optional)')}</span></label>
                <div className="relative">
                  <input
                    id="invite"
                    className="input pr-9 font-mono tracking-wider uppercase"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    maxLength={32}
                    value={invite}
                    onChange={(e) => setInvite(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
                  />
                  <span className="absolute top-1/2 right-3 -translate-y-1/2">
                    {inviteStatus === 'checking' && <LoaderCircle className="size-4 animate-spin text-zinc-400" />}
                    {inviteStatus === 'valid' && <Check className="size-4 text-emerald-600" />}
                    {inviteStatus === 'invalid' && <X className="size-4 text-red-600" />}
                  </span>
                </div>
                <p className={`mt-1 text-xs ${inviteStatus === 'invalid' ? 'text-red-600' : 'text-zinc-500'}`}>
                  {inviteStatus === 'invalid'
                    ? tr('This code is wrong, used up or paused. Fix it, or clear it to send a request.')
                    : inviteStatus === 'valid'
                      ? tr('You can start chatting right after confirming your email.')
                      : tr('With a friend\'s code you\'re in straight away. Without one, an admin approves your account first.')}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label" htmlFor="first-name">{tr('First name')}</label>
                  <input
                    id="first-name"
                    className="input"
                    required
                    maxLength={30}
                    autoComplete="given-name"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="last-name">{tr('Last name')}</label>
                  <input
                    id="last-name"
                    className="input"
                    required
                    maxLength={30}
                    autoComplete="family-name"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <label className="label" htmlFor="username">{tr('Username')}</label>
                <div className="relative">
                  <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-zinc-400">@</span>
                  <input
                    id="username"
                    className="input pr-9 pl-7"
                    required
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    maxLength={24}
                    value={username}
                    onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                  />
                  <span className="absolute top-1/2 right-3 -translate-y-1/2">
                    {nameStatus === 'checking' && <LoaderCircle className="size-4 animate-spin text-zinc-400" />}
                    {nameStatus === 'available' && <Check className="size-4 text-emerald-600" />}
                    {nameStatus === 'taken' && <X className="size-4 text-red-600" />}
                  </span>
                </div>
                <p className={`mt-1 text-xs ${nameStatus === 'taken' ? 'text-red-600' : 'text-zinc-500'}`}>
                  {nameStatus === 'taken' ? tr('That username is taken.') : tr('3–24 characters: letters, numbers and _')}
                </p>
              </div>
            </>
          )}

          <div>
            <label className="label" htmlFor="email">{tr('Email')}</label>
            <input
              id="email"
              className="input"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          {mode !== 'forgot' && (
            <div>
              <div className="flex items-baseline justify-between">
                <label className="label" htmlFor="password">{tr('Password')}</label>
                {mode === 'signin' && (
                  <button type="button" className="text-xs text-brand-700 hover:underline dark:text-brand-400" onClick={() => switchTo('forgot')}>
                    {tr('Forgot password?')}
                  </button>
                )}
              </div>
              <input
                id="password"
                className="input"
                type="password"
                required
                minLength={mode === 'signup' ? 8 : undefined}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              {mode === 'signup' && <p className="mt-1 text-xs text-zinc-500">{tr('At least 8 characters.')}</p>}
            </div>
          )}

          {mode === 'signup' && (
            <p className="text-xs text-zinc-500">
              {tr('By creating an account you confirm you are 16 or older and accept the')}{' '}
              <Link to="/privacy" className="text-brand-700 hover:underline dark:text-brand-400">{tr('privacy notice')}</Link>.
            </p>
          )}

          {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">{error}</p>}
          {notice && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">{notice}</p>}

          <button className="btn-primary w-full py-2.5" disabled={busy}>
            {busy && <LoaderCircle className="size-4 animate-spin" />}
            {mode === 'signin' ? tr('Sign in') : mode === 'signup' ? tr('Create account') : tr('Send reset link')}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-zinc-600 dark:text-zinc-400">
          {mode === 'signin' ? (
            <>{tr('New here?')}{' '}<button className="font-medium text-brand-700 hover:underline dark:text-brand-400" onClick={() => switchTo('signup')}>{tr('Create an account')}</button></>
          ) : (
            <>{tr('Already have an account?')}{' '}<button className="font-medium text-brand-700 hover:underline dark:text-brand-400" onClick={() => switchTo('signin')}>{tr('Sign in')}</button></>
          )}
        </p>
        <p className="mt-3 text-center text-xs text-zinc-500">
          <Link to="/privacy" className="hover:underline">{tr('Privacy')}</Link>
        </p>
      </div>
    </div>
  );
}

type InviteStatus = 'idle' | 'checking' | 'valid' | 'invalid';

/** "Emil invited you": the name behind a personal invite link. */
function useInviterName(code: string): string | null {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    if (!code) return setName(null);
    let cancelled = false;
    supabase.rpc('invite_link_owner_name', { code }).then(({ data }) => { if (!cancelled) setName((data as string | null) ?? null); });
    return () => { cancelled = true; };
  }, [code]);
  return name;
}

function useInviteStatus(code: string): InviteStatus {
  const [status, setStatus] = useState<InviteStatus>('idle');

  useEffect(() => {
    if (code.length < 6) return setStatus('idle');
    setStatus('checking');
    let cancelled = false;
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc('invite_valid', { code });
      if (!cancelled) setStatus(error ? 'idle' : data ? 'valid' : 'invalid');
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [code]);

  return status;
}

type NameStatus = 'idle' | 'checking' | 'available' | 'taken' | 'invalid';

export function useUsernameStatus(name: string, current?: string): NameStatus {
  const [status, setStatus] = useState<NameStatus>('idle');

  useEffect(() => {
    if (!name) return setStatus('idle');
    if (name === current) return setStatus('available');
    if (!/^[a-z0-9_]{3,24}$/.test(name)) return setStatus('invalid');
    setStatus('checking');
    let cancelled = false;
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc('username_available', { name });
      if (!cancelled) setStatus(error ? 'idle' : data ? 'available' : 'taken');
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [name, current]);

  return status;
}
