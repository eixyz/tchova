import { useCallback, useEffect, useState } from 'react';
import { Check, LoaderCircle, UserPlus, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { errorMessage } from '../lib/errors';
import { useToast } from './Toast';
import { tr } from '../lib/i18n';

type Request = { id: string; username: string; display_name: string; email: string; email_confirmed: boolean; created_at: string };

/** People who signed up without a code. Approve lets them in; Decline deletes the account. */
export function JoinRequestsSection() {
  const toast = useToast();
  const [requests, setRequests] = useState<Request[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [declining, setDeclining] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_join_requests');
    if (error) return toast(errorMessage(error));
    setRequests(data as Request[]);
  }, [toast]);

  useEffect(() => { load(); }, [load]);

  async function review(r: Request, approve: boolean) {
    setBusy(r.id);
    const { error } = await supabase.rpc('admin_review_request', { target: r.id, approve });
    setBusy(null);
    setDeclining(null);
    if (error) return toast(errorMessage(error));
    toast(approve ? tr('{0} can now use the app', r.display_name) : tr('Request declined and account deleted'), 'success');
    load();
  }

  return (
    <section className="rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="mb-3 flex items-center gap-2">
        <UserPlus className="size-4 text-brand-700 dark:text-brand-300" />
        <h3 className="flex-1 font-semibold">
          {tr('Requests to join')}{' '}{!!requests?.length && <span className="ml-1 rounded-full bg-brand-700 px-2 py-0.5 text-xs text-white">{requests.length}</span>}
        </h3>
      </div>
      {requests === null ? (
        <LoaderCircle className="mx-auto size-5 animate-spin text-zinc-400" />
      ) : requests.length === 0 ? (
        <p className="text-sm text-zinc-500">{tr('Nobody is waiting.')}</p>
      ) : (
        <ul className="space-y-2">
          {requests.map((r) => (
            <li key={r.id} className="rounded-xl bg-brand-50/70 p-3 text-sm dark:bg-brand-950/40">
              <p className="font-semibold">{r.display_name} <span className="font-normal text-zinc-500">@{r.username}</span></p>
              <p className="text-xs text-zinc-500 break-all">
                {r.email} · {r.email_confirmed ? tr('email confirmed') : tr('email not confirmed yet')} · {new Date(r.created_at).toLocaleString()}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {declining === r.id ? (
                  <>
                    <span className="self-center text-xs text-zinc-600 dark:text-zinc-400">{tr('Delete this account?')}</span>
                    <button className="btn-secondary !py-1 text-red-600" disabled={busy === r.id} onClick={() => review(r, false)}>{tr('Yes, decline')}</button>
                    <button className="btn-secondary !py-1" onClick={() => setDeclining(null)}>{tr('Cancel')}</button>
                  </>
                ) : (
                  <>
                    <button className="btn-primary !py-1" disabled={busy === r.id} onClick={() => review(r, true)}>
                      {busy === r.id ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />}{' '}{tr('Approve')}
                    </button>
                    <button className="btn-secondary !py-1" disabled={busy === r.id} onClick={() => setDeclining(r.id)}>
                      <X className="size-4" />{' '}{tr('Decline')}
                    </button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
