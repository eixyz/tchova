import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, Camera, ShieldCheck, Check, LoaderCircle, LogOut, Monitor, Moon, Sun, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth, useMe } from '../auth/AuthProvider';
import { resizeImage } from '../lib/storage';
import { errorMessage } from '../lib/errors';
import { useTheme, type Theme } from '../lib/theme';
import { Avatar } from '../components/Avatar';
import { useToast } from '../components/Toast';
import { InvitesSection } from '../components/InvitesSection';
import { InstallSection, NotificationsSection } from '../components/DeviceSections';
import { forgetThisDevice } from '../lib/push';
import { DeleteAccount } from '../components/DeleteAccount';
import { BlockedSection } from '../components/BlockedSection';
import { useUsernameStatus } from './AuthPage';

export function SettingsPage() {
  const { id: me, profile } = useMe();
  const { session, refreshProfile } = useAuth();
  const toast = useToast();
  const { theme, setTheme } = useTheme();

  const [firstName, setFirstName] = useState(profile?.first_name ?? '');
  const [lastName, setLastName] = useState(profile?.last_name ?? '');
  const [username, setUsername] = useState(profile?.username ?? '');
  // The profile can arrive after this page first renders (opening /settings directly).
  const [filledFor, setFilledFor] = useState(profile?.id);
  if (profile && filledFor !== profile.id) {
    setFilledFor(profile.id);
    setFirstName(profile.first_name ?? '');
    setLastName(profile.last_name ?? '');
    setUsername(profile.username);
  }
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const nameStatus = useUsernameStatus(username, profile?.username);

  const dirty = !!profile && (
    firstName.trim() !== (profile.first_name ?? '') ||
    lastName.trim() !== (profile.last_name ?? '') ||
    username !== profile.username
  );

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    if (nameStatus === 'taken' || nameStatus === 'invalid') return;
    setSaving(true);
    const { error } = await supabase
      .from('profiles')
      .update({ first_name: firstName.trim(), last_name: lastName.trim() || null, username })
      .eq('id', me);
    setSaving(false);
    if (error) return toast(errorMessage(error));
    await refreshProfile();
    toast('Profile saved', 'success');
  }

  async function changeAvatar(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try {
      const blob = await resizeImage(file);
      const path = `${me}/${Date.now()}.webp`;
      const { error } = await supabase.storage.from('avatars').upload(path, blob, { contentType: 'image/webp' });
      if (error) throw error;
      const old = profile?.avatar_path;
      const { error: updateError } = await supabase.from('profiles').update({ avatar_path: path }).eq('id', me);
      if (updateError) throw updateError;
      if (old) await supabase.storage.from('avatars').remove([old]);
      await refreshProfile();
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setUploading(false);
    }
  }

  async function removeAvatar() {
    const old = profile?.avatar_path;
    if (!old) return;
    const { error } = await supabase.from('profiles').update({ avatar_path: null }).eq('id', me);
    if (error) return toast(errorMessage(error));
    await supabase.storage.from('avatars').remove([old]);
    await refreshProfile();
  }

  async function changePassword(e: FormEvent) {
    e.preventDefault();
    setSavingPassword(true);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setSavingPassword(false);
    if (error) return toast(errorMessage(error));
    setNewPassword('');
    toast('Password changed', 'success');
  }

  return (
    <div className="scroll-thin h-full flex-1 overflow-y-auto">
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-zinc-200 bg-white/90 px-2 py-3 backdrop-blur md:px-6 dark:border-zinc-800 dark:bg-zinc-950/90">
        <Link to="/" className="icon-btn md:hidden" aria-label="Back to chats"><ArrowLeft className="size-5" /></Link>
        <h2 className="text-lg font-semibold">Settings</h2>
      </header>

      <div className="mx-auto max-w-xl space-y-6 px-4 py-6 md:px-6">
        <Section title="Profile">
          <div className="mb-5 flex items-center gap-4">
            <div className="relative">
              {profile && <Avatar name={profile.display_name} seed={profile.id} path={profile.avatar_path} size="xl" />}
              <button
                onClick={() => fileInput.current?.click()}
                disabled={uploading}
                className="absolute right-0 bottom-0 flex size-9 items-center justify-center rounded-full bg-brand-700 text-white shadow ring-4 ring-white hover:bg-brand-800 dark:ring-zinc-900"
                aria-label="Change photo"
              >
                {uploading ? <LoaderCircle className="size-4 animate-spin" /> : <Camera className="size-4" />}
              </button>
              <input
                ref={fileInput}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                hidden
                onChange={(e) => { changeAvatar(e.target.files?.[0]); e.target.value = ''; }}
              />
            </div>
            <div className="text-sm">
              <p className="font-medium">{profile?.display_name}</p>
              <p className="text-zinc-500">{session?.user.email}</p>
              {profile?.avatar_path && (
                <button className="mt-1 text-xs text-red-600 hover:underline dark:text-red-400" onClick={removeAvatar}>Remove photo</button>
              )}
            </div>
          </div>

          <form onSubmit={saveProfile} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="s-first">First name</label>
                <input id="s-first" className="input" maxLength={30} required autoComplete="given-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="s-last">Last name</label>
                <input id="s-last" className="input" maxLength={30} autoComplete="family-name" value={lastName} onChange={(e) => setLastName(e.target.value)} />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="s-username">Username</label>
              <div className="relative">
                <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-zinc-400">@</span>
                <input
                  id="s-username"
                  className="input pr-9 pl-7"
                  maxLength={24}
                  required
                  autoCapitalize="none"
                  spellCheck={false}
                  value={username}
                  onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                />
                <span className="absolute top-1/2 right-3 -translate-y-1/2">
                  {nameStatus === 'checking' && <LoaderCircle className="size-4 animate-spin text-zinc-400" />}
                  {nameStatus === 'available' && username !== profile?.username && <Check className="size-4 text-emerald-600" />}
                  {(nameStatus === 'taken' || nameStatus === 'invalid') && <X className="size-4 text-red-600" />}
                </span>
              </div>
              {nameStatus === 'taken' && <p className="mt-1 text-xs text-red-600">That username is taken.</p>}
              {nameStatus === 'invalid' && <p className="mt-1 text-xs text-red-600">3–24 characters: letters, numbers and _</p>}
            </div>
            <button className="btn-primary" disabled={!dirty || saving || nameStatus === 'taken' || nameStatus === 'invalid' || nameStatus === 'checking'}>
              {saving && <LoaderCircle className="size-4 animate-spin" />} Save changes
            </button>
          </form>
        </Section>

        {profile?.role === 'admin' && (
          <Link
            to="/admin"
            className="flex items-center gap-3 rounded-2xl border border-brand-200 bg-brand-50 px-5 py-4 text-sm font-medium text-brand-800 hover:bg-brand-100 dark:border-brand-900 dark:bg-brand-950/40 dark:text-brand-200"
          >
            <ShieldCheck className="size-5" /> Admin: manage people
          </Link>
        )}

        <Section title="Invite friends">
          <InvitesSection />
        </Section>

        <Section title="Appearance">
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Theme">
            {([
              ['light', 'Light', Sun],
              ['dark', 'Dark', Moon],
              ['system', 'System', Monitor],
            ] as [Theme, string, typeof Sun][]).map(([value, label, Icon]) => (
              <button
                key={value}
                role="radio"
                aria-checked={theme === value}
                onClick={() => setTheme(value)}
                className={`flex flex-col items-center gap-1.5 rounded-xl border px-3 py-3 text-sm transition ${
                  theme === value
                    ? 'border-brand-600 bg-brand-50 text-brand-800 dark:bg-brand-950/50 dark:text-brand-200'
                    : 'border-zinc-200 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900'
                }`}
              >
                <Icon className="size-5" />
                {label}
              </button>
            ))}
          </div>
        </Section>

        <Section title="Notifications">
          <NotificationsSection />
        </Section>

        <InstallSection wrap={(body) => <Section title="Install the app">{body}</Section>} />

        <Section title="Blocked people">
          <BlockedSection />
        </Section>

        <Section title="Account">
          <form onSubmit={changePassword} className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label className="label" htmlFor="s-password">New password</label>
              <input
                id="s-password"
                type="password"
                className="input"
                minLength={8}
                required
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>
            <button className="btn-secondary" disabled={savingPassword || newPassword.length < 8}>
              {savingPassword && <LoaderCircle className="size-4 animate-spin" />} Change password
            </button>
          </form>
          <button
            onClick={async () => { await forgetThisDevice(); await supabase.auth.signOut(); }}
            className="mt-6 flex items-center gap-2 text-sm font-medium text-red-600 hover:underline dark:text-red-400"
          >
            <LogOut className="size-4" /> Sign out
          </button>
          <DeleteAccount me={me} avatarPath={profile?.avatar_path ?? null} />
          <p className="mt-6 text-xs text-zinc-500">
            <Link to="/privacy" className="hover:underline">Privacy</Link>
          </p>
        </Section>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-zinc-200 p-5 dark:border-zinc-800">
      <h3 className="mb-4 text-sm font-semibold tracking-wide text-zinc-500 uppercase">{title}</h3>
      {children}
    </section>
  );
}

