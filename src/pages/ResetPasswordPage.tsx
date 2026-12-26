import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { LoaderCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../auth/AuthProvider';
import { errorMessage } from '../lib/errors';
import { useToast } from '../components/Toast';
import { tr } from '../lib/i18n';

export function ResetPasswordPage() {
  const { session, loading, finishRecovery } = useAuth();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const toast = useToast();

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) return setError(errorMessage(error));
    finishRecovery();
    toast(tr('Password updated'), 'success');
    navigate('/', { replace: true });
  }

  if (loading) return null;

  return (
    <div className="flex min-h-full items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <h1 className="mb-6 text-center text-2xl font-bold tracking-tight">{tr('Choose a new password')}</h1>
        {session ? (
          <form onSubmit={onSubmit} className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
            <div>
              <label className="label" htmlFor="new-password">{tr('New password')}</label>
              <input
                id="new-password"
                className="input"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoFocus
              />
              <p className="mt-1 text-xs text-zinc-500">{tr('At least 8 characters.')}</p>
            </div>
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            <button className="btn-primary w-full" disabled={busy}>
              {busy && <LoaderCircle className="size-4 animate-spin" />}
              {tr('Save password')}
            </button>
          </form>
        ) : (
          <div className="rounded-2xl border border-zinc-200 p-6 text-center text-sm dark:border-zinc-800">
            <p className="text-zinc-600 dark:text-zinc-400">{tr('This reset link is invalid or has expired.')}</p>
            <Link to="/login" className="btn-secondary mt-4">{tr('Back to sign in')}</Link>
          </div>
        )}
      </div>
    </div>
  );
}
