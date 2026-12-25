import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, LoaderCircle, Plus, Share2, Trash2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { errorMessage } from '../lib/errors';
import { APP_NAME } from '../lib/config';
import { SITE_URL } from '../lib/platform';
import { useToast } from './Toast';

type Invite = { code: string; max_uses: number; uses: number; expires_at: string };

function inviteLink(code: string) {
  return `${SITE_URL}/login?invite=${encodeURIComponent(code)}`;
}

/** Codes made by the signed-in user. Each works 5 times within 30 days. */
export function InvitesSection() {
  const toast = useToast();
  const [invites, setInvites] = useState<Invite[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('invites')
      .select('code, max_uses, uses, expires_at')
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false });
    if (error) return toast(errorMessage(error));
    setInvites(data.filter((i) => i.uses < i.max_uses));
  }, [toast]);

  useEffect(() => { load(); }, [load]);

  async function create() {
    setCreating(true);
    const { error } = await supabase.rpc('create_invite');
    setCreating(false);
    if (error) return toast(errorMessage(error));
    load();
  }

  async function remove(code: string) {
    const { error } = await supabase.rpc('delete_invite', { code });
    if (error) return toast(errorMessage(error));
    setInvites((list) => list?.filter((i) => i.code !== code) ?? null);
  }

  async function share(code: string) {
    const url = inviteLink(code);
    const text = `Join me on ${APP_NAME}! Invite code: ${code}`;
    if (navigator.share) {
      try { await navigator.share({ title: APP_NAME, text, url }); return; }
      catch (e) { if ((e as Error).name === 'AbortError') return; }
    }
    copy(code);
  }

  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(inviteLink(code));
      setCopied(code);
      setTimeout(() => setCopied((c) => (c === code ? null : c)), 2000);
    } catch {
      toast('Could not copy. Select the code and copy it yourself.');
    }
  }

  return (
    <div>
      <p className="mb-4 text-sm text-zinc-500">
        {APP_NAME} is invite-only. Send a friend a link; each code works for 5 people within 30 days.
      </p>

      {invites === null ? (
        <LoaderCircle className="size-5 animate-spin text-zinc-400" aria-label="Loading" />
      ) : (
        <ul className="mb-4 space-y-2">
          {invites.map((i) => (
            <li key={i.code} className="flex items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 dark:border-zinc-800">
              <span className="flex-1">
                <span className="font-mono text-sm font-semibold tracking-wider select-all">{i.code}</span>
                <span className="block text-xs text-zinc-500">
                  {i.max_uses - i.uses} of {i.max_uses} left · until {new Date(i.expires_at).toLocaleDateString()}
                </span>
              </span>
              <button className="icon-btn" onClick={() => share(i.code)} aria-label={`Share invite ${i.code}`}>
                <Share2 className="size-4" />
              </button>
              <button className="icon-btn" onClick={() => copy(i.code)} aria-label={`Copy link for ${i.code}`}>
                {copied === i.code ? <Check className="size-4 text-emerald-600" /> : <Copy className="size-4" />}
              </button>
              <button className="icon-btn text-red-600 dark:text-red-400" onClick={() => remove(i.code)} aria-label={`Delete invite ${i.code}`}>
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <button className="btn-secondary" onClick={create} disabled={creating || (invites?.length ?? 0) >= 5}>
        {creating ? <LoaderCircle className="size-4 animate-spin" /> : <Plus className="size-4" />} New invite code
      </button>
    </div>
  );
}
