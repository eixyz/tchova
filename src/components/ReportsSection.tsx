import { useCallback, useEffect, useState } from 'react';
import { Check, Flag, LoaderCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { errorMessage } from '../lib/errors';
import { useToast } from './Toast';
import { tr } from '../lib/i18n';

type Report = {
  id: string; created_at: string; reason: string; details: string | null;
  message_body: string | null; attachment_name: string | null;
  reporter_name: string | null; reporter_username: string | null;
  reported_id: string; reported_name: string | null; reported_username: string | null; reported_suspended: boolean;
  resolved_at: string | null; resolution: string | null; open_reports_on_user: number;
};

const REASON: Record<string, string> = {
  harassment: 'Harassment', inappropriate: 'Inappropriate', spam: 'Spam', other: 'Other',
};

/** Reports from users, for the admin page. onOpenUser searches for that person below. */
export function ReportsSection({ onOpenUser }: { onOpenUser: (username: string) => void }) {
  const toast = useToast();
  const [reports, setReports] = useState<Report[] | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_reports', { show_resolved: showResolved });
    if (error) return toast(errorMessage(error));
    setReports(data as Report[]);
  }, [showResolved, toast]);

  useEffect(() => { load(); }, [load]);

  async function resolve(id: string) {
    const { error } = await supabase.rpc('admin_resolve_report', { report: id, note: notes[id] ?? null });
    if (error) return toast(errorMessage(error));
    toast(tr('Marked as handled'), 'success');
    load();
  }

  const open = reports?.filter((r) => !r.resolved_at).length ?? 0;
  return (
    <section className="rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="mb-3 flex items-center gap-2">
        <Flag className="size-4 text-red-600" />
        <h3 className="flex-1 font-semibold">{tr('Reports')}{' '}{open > 0 && <span className="ml-1 rounded-full bg-red-600 px-2 py-0.5 text-xs text-white">{open}</span>}</h3>
        <label className="flex items-center gap-1.5 text-xs text-zinc-500">
          <input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} className="accent-brand-700" />
          {tr('Show handled')}
        </label>
      </div>
      {reports === null ? (
        <LoaderCircle className="mx-auto size-5 animate-spin text-zinc-400" />
      ) : reports.length === 0 ? (
        <p className="text-sm text-zinc-500">{tr('No open reports. 🎉')}</p>
      ) : (
        <ul className="space-y-3">
          {reports.map((r) => (
            <li key={r.id} className={`rounded-xl p-3 text-sm ${r.resolved_at ? 'bg-zinc-50 opacity-70 dark:bg-zinc-900' : 'bg-red-50 dark:bg-red-950/30'}`}>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-red-700 ring-1 ring-red-200 dark:bg-zinc-900 dark:text-red-300 dark:ring-red-900">{tr(REASON[r.reason] ?? r.reason)}</span>
                <button className="font-semibold hover:underline" onClick={() => r.reported_username && onOpenUser(r.reported_username)}>
                  {r.reported_name ?? tr('Deleted user')} {r.reported_username && <span className="font-normal text-zinc-500">@{r.reported_username}</span>}
                </button>
                {r.reported_suspended && <span className="text-xs text-red-600">{tr('suspended')}</span>}
                {r.open_reports_on_user > 1 && <span className="text-xs text-zinc-500">· {r.open_reports_on_user}{' '}{tr('open reports')}</span>}
              </div>
              <p className="mt-1 text-xs text-zinc-500">
                {tr('Reported by')}{' '}{r.reporter_name ?? tr('a deleted user')}{r.reporter_username ? ` (@${r.reporter_username})` : ''} · {new Date(r.created_at).toLocaleString()}
              </p>
              {(r.message_body || r.attachment_name) && (
                <blockquote className="mt-2 rounded-lg border-l-4 border-red-300 bg-white px-3 py-2 whitespace-pre-wrap dark:bg-zinc-900">
                  {r.message_body}{r.attachment_name && <span className="block text-xs text-zinc-500">📎 {r.attachment_name}</span>}
                </blockquote>
              )}
              {r.details && <p className="mt-2"><span className="text-zinc-500">{tr('Note:')}{' '}</span>{r.details}</p>}
              {r.resolved_at ? (
                <p className="mt-2 text-xs text-zinc-500">{tr('Handled')}{' '}{new Date(r.resolved_at).toLocaleDateString()}{r.resolution ? `: ${r.resolution}` : ''}</p>
              ) : (
                <div className="mt-2 flex gap-2">
                  <input
                    className="input py-1.5"
                    placeholder={tr('What did you do? (optional)')}
                    maxLength={300}
                    value={notes[r.id] ?? ''}
                    onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })}
                  />
                  <button className="btn-primary shrink-0 px-3 py-1.5" onClick={() => resolve(r.id)}>
                    <Check className="size-4" />{' '}{tr('Handled')}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-zinc-500">{tr('To act on someone, tap their name: it searches for them below, where you can suspend or delete the account.')}</p>
    </section>
  );
}
