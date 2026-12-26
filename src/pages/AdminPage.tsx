import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router';
import { ArrowLeft, Ban, ChevronDown, LoaderCircle, Search, ShieldCheck, Trash2, Undo2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { errorMessage } from '../lib/errors';
import { useMe } from '../auth/AuthProvider';
import { Avatar } from '../components/Avatar';
import { useToast } from '../components/Toast';
import { ReportsSection } from '../components/ReportsSection';
import { JoinRequestsSection } from '../components/JoinRequestsSection';
import { tr } from '../lib/i18n';

type AdminUser = {
  id: string;
  username: string;
  first_name: string | null;
  last_name: string | null;
  display_name: string;
  avatar_path: string | null;
  role: 'user' | 'admin';
  suspended_at: string | null;
  suspension_reason: string | null;
  email: string;
  created_at: string;
  last_seen_at: string;
  messages: number;
};

const date = (iso: string) => new Date(iso).toLocaleDateString();

export function AdminPage() {
  const { profile } = useMe();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async (search: string) => {
    const { data, error } = await supabase.rpc('admin_users', { q: search || null });
    if (error) return toast(errorMessage(error));
    setUsers(data as AdminUser[]);
  }, [toast]);

  useEffect(() => {
    const t = setTimeout(() => load(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q, load]);

  if (profile && profile.role !== 'admin') return <Navigate to="/" replace />;

  return (
    <div className="scroll-thin h-full flex-1 overflow-y-auto">
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-zinc-200 bg-white/90 px-2 py-3 backdrop-blur md:px-6 dark:border-zinc-800 dark:bg-zinc-950/90">
        <Link to="/settings" className="icon-btn" aria-label={tr('Back to settings')}><ArrowLeft className="size-5" /></Link>
        <h2 className="text-lg font-semibold">{tr('Admin')}</h2>
        {users && <span className="text-sm text-zinc-500">· {users.length} {users.length === 1 ? 'person' : 'people'}</span>}
      </header>

      <div className="mx-auto max-w-2xl space-y-4 px-4 py-6 md:px-6">
        <JoinRequestsSection />
        <ReportsSection onOpenUser={(u) => setQ(u)} />

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
          <input
            className="input pl-9"
            placeholder={tr('Search name, @username or email')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label={tr('Search people')}
          />
        </div>

        {users === null ? (
          <LoaderCircle className="mx-auto size-6 animate-spin text-zinc-400" aria-label={tr('Loading')} />
        ) : users.length === 0 ? (
          <p className="text-center text-sm text-zinc-500">{tr('Nobody found.')}</p>
        ) : (
          <ul className="divide-y divide-zinc-200 rounded-2xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {users.map((u) => (
              <li key={u.id}>
                <button
                  className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900"
                  onClick={() => setOpen(open === u.id ? null : u.id)}
                  aria-expanded={open === u.id}
                >
                  <Avatar name={u.display_name} seed={u.id} path={u.avatar_path} size="md" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate font-medium">{u.display_name}</span>
                      {u.role === 'admin' && <Badge tone="brand"><ShieldCheck className="size-3" />{' '}{tr('Admin')}</Badge>}
                      {u.suspended_at && <Badge tone="red"><Ban className="size-3" />{' '}{tr('Suspended')}</Badge>}
                    </span>
                    <span className="block truncate text-xs text-zinc-500">@{u.username} · {u.email}</span>
                  </span>
                  <ChevronDown className={`size-4 shrink-0 text-zinc-400 transition ${open === u.id ? 'rotate-180' : ''}`} />
                </button>
                {open === u.id && (
                  <UserPanel
                    user={u}
                    onChanged={() => load(q.trim())}
                    onDeleted={() => { setOpen(null); load(q.trim()); }}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Badge({ tone, children }: { tone: 'brand' | 'red'; children: React.ReactNode }) {
  const colors = tone === 'red'
    ? 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300'
    : 'bg-brand-50 text-brand-800 dark:bg-brand-950/50 dark:text-brand-200';
  return <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${colors}`}>{children}</span>;
}

function UserPanel({ user, onChanged, onDeleted }: { user: AdminUser; onChanged: () => void; onDeleted: () => void }) {
  const toast = useToast();
  const [first, setFirst] = useState(user.first_name ?? '');
  const [last, setLast] = useState(user.last_name ?? '');
  const [username, setUsername] = useState(user.username);
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const isAdmin = user.role === 'admin';
  const dirty = first.trim() !== (user.first_name ?? '') || last.trim() !== (user.last_name ?? '') || username !== user.username;

  async function run(label: string, action: () => Promise<void>, done: string) {
    setBusy(label);
    try {
      await action();
      toast(done, 'success');
      onChanged();
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const call = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) throw error;
    return data;
  };

  function save(e: FormEvent) {
    e.preventDefault();
    run('save', async () => {
      await call('admin_update_profile', { target: user.id, new_first_name: first.trim(), new_last_name: last.trim() || null, new_username: username });
    }, tr('Profile updated'));
  }

  const removePhoto = () => run('photo', async () => {
    const path = await call('admin_remove_avatar', { target: user.id }) as string | null;
    if (path) await supabase.storage.from('avatars').remove([path]);
  }, tr('Photo removed'));

  const setSuspended = (suspend: boolean) => run('suspend', async () => {
    await call('admin_set_suspended', { target: user.id, suspend, reason: suspend ? reason : null });
    setReason('');
  }, suspend ? tr('Account suspended') : tr('Suspension lifted'));

  async function remove() {
    setBusy('delete');
    try {
      const files = await call('admin_delete_user', { target: user.id }) as { avatar: string | null; attachments: string[] };
      for (let i = 0; i < files.attachments.length; i += 100) {
        await supabase.storage.from('attachments').remove(files.attachments.slice(i, i + 100));
      }
      if (files.avatar) await supabase.storage.from('avatars').remove([files.avatar]);
      toast(tr('Account deleted'), 'success');
      onDeleted();
    } catch (e) {
      toast(errorMessage(e));
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5 border-t border-zinc-200 bg-zinc-50/60 px-4 py-4 text-sm dark:border-zinc-800 dark:bg-zinc-900/40">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-zinc-500 sm:grid-cols-4">
        <div><dt>{tr('Joined')}</dt><dd className="text-zinc-800 dark:text-zinc-200">{date(user.created_at)}</dd></div>
        <div><dt>{tr('Last seen')}</dt><dd className="text-zinc-800 dark:text-zinc-200">{date(user.last_seen_at)}</dd></div>
        <div><dt>{tr('Messages')}</dt><dd className="text-zinc-800 dark:text-zinc-200">{user.messages}</dd></div>
        {user.suspended_at && <div><dt>{tr('Suspended')}</dt><dd className="text-zinc-800 dark:text-zinc-200">{date(user.suspended_at)}</dd></div>}
      </dl>
      {user.suspension_reason && <p className="text-xs text-zinc-600 dark:text-zinc-400">{tr('Reason:')}{' '}{user.suspension_reason}</p>}

      {isAdmin ? (
        <p className="text-xs text-zinc-500">{tr('Admins are managed in the Supabase SQL editor, not here.')}</p>
      ) : (
        <>
          <form onSubmit={save} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor={`a-first-${user.id}`}>{tr('First name')}</label>
                <input id={`a-first-${user.id}`} className="input" required maxLength={30} value={first} onChange={(e) => setFirst(e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor={`a-last-${user.id}`}>{tr('Last name')}</label>
                <input id={`a-last-${user.id}`} className="input" maxLength={30} value={last} onChange={(e) => setLast(e.target.value)} />
              </div>
            </div>
            <div>
              <label className="label" htmlFor={`a-user-${user.id}`}>{tr('Username')}</label>
              <div className="relative">
                <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-zinc-400">@</span>
                <input
                  id={`a-user-${user.id}`}
                  className="input pl-7"
                  required
                  maxLength={24}
                  spellCheck={false}
                  value={username}
                  onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" disabled={!dirty || !!busy}>
                {busy === 'save' && <LoaderCircle className="size-4 animate-spin" />}{' '}{tr('Save')}
              </button>
              {user.avatar_path && (
                <button type="button" className="btn-secondary" disabled={!!busy} onClick={removePhoto}>
                  {busy === 'photo' && <LoaderCircle className="size-4 animate-spin" />}{' '}{tr('Remove photo')}
                </button>
              )}
            </div>
          </form>

          <div className="space-y-2 border-t border-zinc-200 pt-4 dark:border-zinc-800">
            {user.suspended_at ? (
              <button className="btn-secondary" disabled={!!busy} onClick={() => setSuspended(false)}>
                {busy === 'suspend' ? <LoaderCircle className="size-4 animate-spin" /> : <Undo2 className="size-4" />}{' '}{tr('Lift suspension')}
              </button>
            ) : (
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  className="input flex-1"
                  placeholder={tr('Reason (only admins see it)')}
                  maxLength={300}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  aria-label={tr('Suspension reason')}
                />
                <button className="btn-secondary text-red-700 dark:text-red-300" disabled={!!busy} onClick={() => setSuspended(true)}>
                  {busy === 'suspend' ? <LoaderCircle className="size-4 animate-spin" /> : <Ban className="size-4" />}{' '}{tr('Suspend')}
                </button>
              </div>
            )}
            <p className="text-xs text-zinc-500">
              {tr('A suspended person can still sign in and read, but cannot send messages, start chats or invite anyone.')}
            </p>
          </div>

          {user.suspended_at && (
            <div className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-3 dark:border-red-900 dark:bg-red-950/40">
              <p className="font-medium text-red-800 dark:text-red-200">{tr('Delete this account')}</p>
              <p className="text-xs text-red-700 dark:text-red-300">
                {tr('Removes the login, profile, photo and files. Their messages show as “This message was deleted”. Cannot be undone.')}
              </p>
              <label className="block text-xs text-red-800 dark:text-red-200" htmlFor={`a-del-${user.id}`}>{tr('Type')}{' '}{user.username}{' '}{tr('to confirm')}</label>
              <div className="flex gap-2">
                <input id={`a-del-${user.id}`} className="input flex-1" autoComplete="off" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                <button className="btn-primary bg-red-600 hover:bg-red-700" disabled={confirm !== user.username || !!busy} onClick={remove}>
                  {busy === 'delete' ? <LoaderCircle className="size-4 animate-spin" /> : <Trash2 className="size-4" />}{' '}{tr('Delete')}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
