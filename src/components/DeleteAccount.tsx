import { useState } from 'react';
import { LoaderCircle, Trash2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { errorMessage } from '../lib/errors';
import { forgetThisDevice } from '../lib/push';
import { useToast } from './Toast';
import { tr } from '../lib/i18n';

async function deleteAccount(me: string, avatarPath: string | null) {
  // Files first: storage objects cannot be removed from SQL.
  const { data: sent, error } = await supabase
    .from('messages')
    .select('attachment_path')
    .eq('sender_id', me)
    .not('attachment_path', 'is', null);
  if (error) throw error;
  const paths = sent.map((m) => m.attachment_path as string);
  for (let i = 0; i < paths.length; i += 100) {
    await supabase.storage.from('attachments').remove(paths.slice(i, i + 100));
  }
  const { data: avatars } = await supabase.storage.from('avatars').list(me, { limit: 1000 });
  const avatarFiles = (avatars ?? []).map((f) => `${me}/${f.name}`);
  if (avatarPath && !avatarFiles.includes(avatarPath)) avatarFiles.push(avatarPath);
  if (avatarFiles.length) await supabase.storage.from('avatars').remove(avatarFiles);

  await forgetThisDevice();
  const { error: rpcError } = await supabase.rpc('delete_my_account');
  if (rpcError) throw rpcError;
  await supabase.auth.signOut({ scope: 'local' });
}

/** "Delete account" with an inline confirmation (type DELETE). */
export function DeleteAccount({ me, avatarPath }: { me: string; avatarPath: string | null }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    try {
      await deleteAccount(me, avatarPath);
    } catch (e) {
      toast(errorMessage(e));
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="mt-3 flex items-center gap-2 text-sm text-zinc-500 hover:text-red-600 hover:underline dark:hover:text-red-400"
      >
        <Trash2 className="size-4" />{' '}{tr('Delete account')}
      </button>
    );
  }

  return (
    <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm dark:border-red-900 dark:bg-red-950/40">
      <p className="font-medium text-red-800 dark:text-red-200">{tr('Delete your account for good?')}</p>
      <p className="mt-1 text-red-700 dark:text-red-300">
        {tr('Your profile, photo, invites and the files you sent are removed. Your messages show as “This message was deleted”. This cannot be undone.')}
      </p>
      <label className="mt-3 block text-red-800 dark:text-red-200" htmlFor="confirm-delete">{tr('Type DELETE to confirm')}</label>
      <input
        id="confirm-delete"
        className="input mt-1"
        autoComplete="off"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
      />
      <div className="mt-3 flex gap-2">
        <button
          className="btn-primary bg-red-600 hover:bg-red-700"
          disabled={typed !== 'DELETE' || busy}
          onClick={run}
        >
          {busy && <LoaderCircle className="size-4 animate-spin" />}{' '}{tr('Delete account')}
        </button>
        <button className="btn-secondary" disabled={busy} onClick={() => { setOpen(false); setTyped(''); }}>
          {tr('Cancel')}
        </button>
      </div>
    </div>
  );
}
