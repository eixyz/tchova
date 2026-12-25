import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { LoaderCircle, MessageCircle } from 'lucide-react';
import type { EmailOtpType } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { APP_NAME } from '../lib/config';
import { errorMessage } from '../lib/errors';

const TYPES: EmailOtpType[] = ['signup', 'recovery', 'email_change', 'email', 'invite', 'magiclink'];

/**
 * Links in Tchova's emails land here (tchova.eloviada.com/auth/confirm?token_hash=…&type=…)
 * instead of on the Supabase address. The token is checked only when this page
 * runs, so email scanners that just open links cannot use it up.
 */
export function ConfirmPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const tokenHash = params.get('token_hash');
    const type = params.get('type') as EmailOtpType | null;
    if (!tokenHash || !type || !TYPES.includes(type)) {
      setError('This link is incomplete. Open it again from the email.');
      return;
    }
    supabase.auth.verifyOtp({ token_hash: tokenHash, type }).then(({ error }) => {
      if (error) {
        setError(/expired|invalid/i.test(error.message)
          ? 'This link has expired or was already used. Ask for a new one.'
          : errorMessage(error));
        return;
      }
      // A password-reset link signs in with "recovery", which shows the new-password form.
      navigate(type === 'recovery' ? '/reset-password' : '/', { replace: true });
    });
  }, [params, navigate]);

  return (
    <div className="flex min-h-full items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm text-center">
        <span className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-brand-700 text-white">
          <MessageCircle className="size-7" />
        </span>
        <h1 className="text-xl font-bold">{APP_NAME}</h1>
        {error ? (
          <>
            <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">{error}</p>
            <Link to="/login" className="mt-4 inline-block text-sm font-medium text-brand-700 hover:underline dark:text-brand-400">Go to sign in</Link>
          </>
        ) : (
          <p className="mt-4 flex items-center justify-center gap-2 text-sm text-zinc-500">
            <LoaderCircle className="size-4 animate-spin" /> Confirming…
          </p>
        )}
      </div>
    </div>
  );
}
