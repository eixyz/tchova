import { useCallback, useEffect, useState } from 'react';
import { Check, ChevronDown, Copy, LoaderCircle, Plus, RefreshCw, Share2, Trash2 } from 'lucide-react';
import { Switch } from './Switch';
import { supabase } from '../lib/supabase';
import { errorMessage } from '../lib/errors';
import { APP_NAME } from '../lib/config';
import { SITE_URL } from '../lib/platform';
import { useToast } from './Toast';
import { tr } from '../lib/i18n';

type Invite = { code: string; max_uses: number; uses: number; expires_at: string };

type PersonalLink = { code: string; enabled: boolean; uses: number };

function inviteLink(code: string) {
  return `${SITE_URL}/login?invite=${encodeURIComponent(code)}`;
}
const personalUrl = (code: string) => `${SITE_URL}/join/${encodeURIComponent(code)}`;

async function shareOrCopy(url: string, text: string, onCopied: () => void, onFail: () => void) {
  if (navigator.share) {
    try { await navigator.share({ title: APP_NAME, text, url }); return; }
    catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(url); onCopied(); } catch { onFail(); }
}

/** Your permanent link: friends who open it can join straight away. */
function PersonalLinkCard() {
  const toast = useToast();
  const [link, setLink] = useState<PersonalLink | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    supabase.rpc('my_invite_link').then(({ data, error }) => {
      if (error) toast(errorMessage(error)); else setLink(data as PersonalLink);
    });
  }, [toast]);

  async function call(fn: 'reset_invite_link' | 'set_invite_link_enabled', args?: Record<string, unknown>) {
    setBusy(true);
    const { data, error } = await supabase.rpc(fn, args);
    setBusy(false);
    if (error) return toast(errorMessage(error));
    setLink(data as PersonalLink);
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(personalUrl(link.code));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { toast(tr('Could not copy. Select the link and copy it yourself.')); }
  }

  if (!link) return <LoaderCircle className="mb-4 size-5 animate-spin text-zinc-400" aria-label={tr('Loading')} />;
  const url = personalUrl(link.code);
  return (
    <div className="mb-5 rounded-2xl border border-brand-200 bg-brand-50/60 p-4 dark:border-brand-900 dark:bg-brand-950/40">
      <div className="mb-2 flex items-center justify-between gap-3">
        <span className="text-sm font-semibold">{tr('Your invite link')}</span>
        <Switch checked={link.enabled} onChange={() => call('set_invite_link_enabled', { on_off: !link.enabled })} label={tr('Invite link on')} />
      </div>
      <p className={`mb-3 font-mono text-sm break-all select-all ${link.enabled ? '' : 'text-zinc-400 line-through'}`}>{url}</p>
      {link.enabled ? (
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" onClick={() => shareOrCopy(url, tr('Join me on {0}!', APP_NAME), () => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, () => toast(tr('Could not share. Copy the link instead.')))}>
            <Share2 className="size-4" />{' '}{tr('Share')}
          </button>
          <button className="btn-secondary" onClick={copy}>
            {copied ? <Check className="size-4 text-emerald-600" /> : <Copy className="size-4" />} {copied ? tr('Copied') : tr('Copy')}
          </button>
        </div>
      ) : (
        <p className="text-sm text-zinc-500">{tr('Your link is off. Nobody can join with it until you turn it back on.')}</p>
      )}
      <p className="mt-3 text-xs text-zinc-500">
        {tr('Works for anyone you send it to, up to 10 people a day.')}{' '}{link.uses > 0 && (link.uses === 1 ? tr('1 person has joined with it.') : tr('{0} people have joined with it.', link.uses)) + ' '}
        {confirmReset ? (
          <span className="inline-flex items-center gap-2">
            {tr('Old link stops working.')}
            <button className="font-semibold text-red-600 hover:underline" disabled={busy} onClick={() => { setConfirmReset(false); call('reset_invite_link'); }}>{tr('Make new link')}</button>
            <button className="hover:underline" onClick={() => setConfirmReset(false)}>{tr('Cancel')}</button>
          </span>
        ) : (
          <button className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline dark:text-brand-300" onClick={() => setConfirmReset(true)}>
            <RefreshCw className="size-3" />{' '}{tr('New link')}
          </button>
        )}
      </p>
    </div>
  );
}

/** Codes made by the signed-in user. Each works 5 times within 30 days. */
export function InvitesSection() {
  const toast = useToast();
  const [invites, setInvites] = useState<Invite[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [showCodes, setShowCodes] = useState(false);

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
    const text = tr('Join me on {0}! Invite code: {1}', APP_NAME, code);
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
      toast(tr('Could not copy. Select the code and copy it yourself.'));
    }
  }

  return (
    <div>
      <p className="mb-4 text-sm text-zinc-500">
        {tr('Friends with your link join straight away. Anyone else can sign up too, but waits until an admin approves them.')}
      </p>

      <PersonalLinkCard />

      <button className="mb-3 flex items-center gap-1 text-sm font-semibold text-zinc-600 dark:text-zinc-300" onClick={() => setShowCodes((v) => !v)} aria-expanded={showCodes}>
        <ChevronDown className={`size-4 transition ${showCodes ? 'rotate-180' : ''}`} />{' '}{tr('One-off codes')}{' '}{invites?.length ? `(${invites.length})` : ''}
      </button>
      {showCodes && (<>
      <p className="mb-3 text-xs text-zinc-500">{tr('For one group of friends: each code works for 5 people within 30 days.')}</p>

      {invites === null ? (
        <LoaderCircle className="size-5 animate-spin text-zinc-400" aria-label={tr('Loading')} />
      ) : (
        <ul className="mb-4 space-y-2">
          {invites.map((i) => (
            <li key={i.code} className="flex items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 dark:border-zinc-800">
              <span className="flex-1">
                <span className="font-mono text-sm font-semibold tracking-wider select-all">{i.code}</span>
                <span className="block text-xs text-zinc-500">
                  {i.max_uses - i.uses}{' '}{tr('of')}{' '}{i.max_uses}{' '}{tr('left · until')}{' '}{new Date(i.expires_at).toLocaleDateString()}
                </span>
              </span>
              <button className="icon-btn" onClick={() => share(i.code)} aria-label={tr('Share invite {0}', i.code)}>
                <Share2 className="size-4" />
              </button>
              <button className="icon-btn" onClick={() => copy(i.code)} aria-label={tr('Copy link for {0}', i.code)}>
                {copied === i.code ? <Check className="size-4 text-emerald-600" /> : <Copy className="size-4" />}
              </button>
              <button className="icon-btn text-red-600 dark:text-red-400" onClick={() => remove(i.code)} aria-label={tr('Delete invite {0}', i.code)}>
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <button className="btn-secondary" onClick={create} disabled={creating || (invites?.length ?? 0) >= 5}>
        {creating ? <LoaderCircle className="size-4 animate-spin" /> : <Plus className="size-4" />}{' '}{tr('New invite code')}
      </button>
      </>)}
    </div>
  );
}
