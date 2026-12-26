import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  ArrowLeft, Bell, Camera, Check, ChevronRight, KeyRound, Languages, LoaderCircle, Lock, LogOut, Monitor, Moon, Pencil, ShieldCheck, Sun, UserPlus, X,
} from 'lucide-react';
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
import { Switch } from '../components/Switch';
import { tr, setLang, useLang, type Lang } from '../lib/i18n';
import { useUsernameStatus } from './AuthPage';

const MAX_BIO = 140;
type Page = 'profile' | 'invite' | 'notifications' | 'privacy' | 'look' | 'account';

export function SettingsPage() {
  const { id: me, profile } = useMe();
  const { session, refreshProfile } = useAuth();
  const toast = useToast();
  const { theme, setTheme } = useTheme();
  const lang = useLang();
  const navigate = useNavigate();
  // Each part is its own screen (/settings?page=profile), so "back" works.
  const [params] = useSearchParams();
  const page = params.get('page') as Page | null;

  const [firstName, setFirstName] = useState(profile?.first_name ?? '');
  const [lastName, setLastName] = useState(profile?.last_name ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [username, setUsername] = useState(profile?.username ?? '');
  // The profile can arrive after this page first renders (opening /settings directly).
  const [filledFor, setFilledFor] = useState(profile?.id);
  if (profile && filledFor !== profile.id) {
    setFilledFor(profile.id);
    setFirstName(profile.first_name ?? '');
    setLastName(profile.last_name ?? '');
    setUsername(profile.username);
    setBio(profile.bio ?? '');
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
    username !== profile.username ||
    bio.trim() !== (profile.bio ?? '')
  );

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    if (nameStatus === 'taken' || nameStatus === 'invalid') return;
    setSaving(true);
    const { error } = await supabase
      .from('profiles')
      .update({ first_name: firstName.trim(), last_name: lastName.trim() || null, username, bio: bio.trim() || null })
      .eq('id', me);
    setSaving(false);
    if (error) return toast(errorMessage(error));
    await refreshProfile();
    toast(tr('Profile saved'), 'success');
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
    toast(tr('Password changed'), 'success');
  }

  const photo = (
        <div className="relative">
          {profile && <Avatar name={profile.display_name} seed={profile.id} path={profile.avatar_path} size="xl" />}
          <button
            onClick={() => fileInput.current?.click()}
            disabled={uploading}
            className="absolute right-0 bottom-0 flex size-9 items-center justify-center rounded-full bg-brand-700 text-white shadow ring-4 ring-white hover:bg-brand-800 dark:ring-zinc-950"
            aria-label={tr('Change photo')}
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
  );

  async function setHidden(hide: boolean) {
    const { error } = await supabase.from('profiles').update({ hide_last_seen: hide }).eq('id', me);
    if (error) return toast(errorMessage(error));
    await refreshProfile();
  }

  const titles: Record<Page, string> = {
    profile: tr('Edit profile'), invite: tr('Invite friends'), notifications: tr('Notifications'),
    privacy: tr('Privacy'), look: tr('Language and appearance'), account: tr('Account'),
  };
  const known = page && page in titles ? page : null;
  const langName: Record<Lang, string> = { en: 'English', pt: 'Português' };
  const themeName: Record<Theme, string> = { light: tr('Light'), dark: tr('Dark'), system: tr('System') };

  return (
    <div className="scroll-thin h-full flex-1 overflow-y-auto">
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-zinc-200 bg-white/90 px-2 py-3 backdrop-blur md:px-6 dark:border-zinc-800 dark:bg-zinc-950/90">
        {known
          ? <button className="icon-btn" onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/settings', { replace: true }))} aria-label={tr('Back to settings')}><ArrowLeft className="size-5" /></button>
          : <Link to="/" className="icon-btn md:hidden" aria-label={tr('Back to chats')}><ArrowLeft className="size-5" /></Link>}
        <h2 className="text-lg font-semibold">{known ? titles[known] : tr('Settings')}</h2>
      </header>

      <div className="mx-auto max-w-xl space-y-5 px-4 py-6 md:px-6">
        {!known && (
          <>
            <div className="flex flex-col items-center text-center">
              {photo}
              <p className="mt-3 text-xl font-semibold">{profile?.display_name}</p>
              <p className="text-sm text-zinc-500">@{profile?.username}</p>
              {profile?.bio && <p className="mt-2 max-w-sm text-sm whitespace-pre-wrap">{profile.bio}</p>}
              <Link to="/settings?page=profile" className="btn-secondary mt-3 rounded-full"><Pencil className="size-4" />{tr('Edit profile')}</Link>
            </div>

            <Rows>
              <Row page="invite" icon={<UserPlus />} title={tr('Invite friends')} text={tr('Your personal link and codes')} />
              {profile?.role === 'admin' && <Row to="/admin" icon={<ShieldCheck />} title={tr('Admin')} text={tr('People, requests and reports')} />}
            </Rows>
            <Rows>
              <Row page="look" icon={<Languages />} title={tr('Language and appearance')} text={`${langName[lang]} · ${themeName[theme]}`} />
              <Row page="notifications" icon={<Bell />} title={tr('Notifications')} text={tr('On this device')} />
              <Row page="privacy" icon={<Lock />} title={tr('Privacy')} text={tr('Last seen, blocked people')} />
              <Row page="account" icon={<KeyRound />} title={tr('Account')} text={tr('Password, sign out, delete account')} />
            </Rows>

            <InstallSection wrap={(body) => <Section title={tr('Install the app')}>{body}</Section>} />
          </>
        )}

        {known === 'profile' && (
          <Section>
            <div className="mb-5 flex flex-col items-center gap-2">
              {photo}
              {profile?.avatar_path && (
                <button className="text-xs text-red-600 hover:underline dark:text-red-400" onClick={removeAvatar}>{tr('Remove photo')}</button>
              )}
            </div>
            <form onSubmit={saveProfile} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label" htmlFor="s-first">{tr('First name')}</label>
                  <input id="s-first" className="input" maxLength={30} required autoComplete="given-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
                </div>
                <div>
                  <label className="label" htmlFor="s-last">{tr('Last name')}</label>
                  <input id="s-last" className="input" maxLength={30} autoComplete="family-name" value={lastName} onChange={(e) => setLastName(e.target.value)} />
                </div>
              </div>
              <div>
                <label className="label" htmlFor="s-username">{tr('Username')}</label>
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
                {nameStatus === 'taken' && <p className="mt-1 text-xs text-red-600">{tr('That username is taken.')}</p>}
                {nameStatus === 'invalid' && <p className="mt-1 text-xs text-red-600">{tr('3–24 characters: letters, numbers and _')}</p>}
              </div>
              <div>
                <label className="label" htmlFor="s-bio">{tr('About you')}</label>
                <textarea id="s-bio" className="input resize-none" rows={2} maxLength={MAX_BIO} value={bio} onChange={(e) => setBio(e.target.value)} placeholder={tr('e.g. Student in Maputo. Football and marrabenta.')} />
                <p className="mt-1 flex justify-between text-xs text-zinc-500"><span>{tr('Everyone on Tchova can see this.')}</span><span>{bio.length}/{MAX_BIO}</span></p>
              </div>
              <button className="btn-primary" disabled={!dirty || saving || nameStatus === 'taken' || nameStatus === 'invalid' || nameStatus === 'checking'}>
                {saving && <LoaderCircle className="size-4 animate-spin" />}{' '}{tr('Save changes')}
              </button>
            </form>
          </Section>
        )}

        {known === 'invite' && <Section><InvitesSection /></Section>}
        {known === 'notifications' && <Section><NotificationsSection /></Section>}

        {known === 'look' && (
          <>
            <Section title={tr('Language')}>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={tr('Language')}>
                {(['pt', 'en'] as Lang[]).map((l) => (
                  <button key={l} role="radio" aria-checked={lang === l} lang={l} onClick={() => setLang(l)}
                    className={`rounded-xl border px-3 py-3 text-sm font-medium transition ${
                      lang === l ? 'border-brand-600 bg-brand-50 text-brand-800 dark:bg-brand-950/50 dark:text-brand-200' : 'border-zinc-200 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900'
                    }`}>
                    {langName[l]}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-zinc-500">{tr('Notifications use this language too.')}</p>
            </Section>
            <Section title={tr('Appearance')}>
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={tr('Theme')}>
                {([
                  ['light', tr('Light'), Sun],
                  ['dark', tr('Dark'), Moon],
                  ['system', tr('System'), Monitor],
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
          </>
        )}

        {known === 'privacy' && (
          <>
            <Section title={tr('Last seen')}>
              <label className="flex cursor-pointer items-center gap-3">
                <span className="flex-1 text-sm">
                  {tr('Hide when I’m online')}
                  <span className="block text-xs text-zinc-500">{tr('Nobody sees that you are online or when you last were. You can still see others.')}</span>
                </span>
                <Switch checked={!!profile?.hide_last_seen} onChange={() => setHidden(!profile?.hide_last_seen)} label={tr('Hide when I’m online')} />
              </label>
            </Section>
            <Section title={tr('Status')}>
              <p className="text-sm text-zinc-600 dark:text-zinc-400">{tr('Your status is seen by people you have written to and people in your groups, never by people you blocked. It disappears after 24 hours.')}</p>
            </Section>
            <Section title={tr('Blocked people')}><BlockedSection /></Section>
            <p className="text-center text-xs text-zinc-500"><Link to="/privacy" className="hover:underline">{tr('Privacy notice')}</Link></p>
          </>
        )}

        {known === 'account' && (
          <>
            <Section title={tr('Email')}><p className="text-sm">{session?.user.email}</p></Section>
            <Section title={tr('Password')}>
              <form onSubmit={changePassword} className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <label className="label" htmlFor="s-password">{tr('New password')}</label>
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
                  {savingPassword && <LoaderCircle className="size-4 animate-spin" />}{' '}{tr('Change password')}
                </button>
              </form>
            </Section>
            <Section>
              <button
                onClick={async () => { await forgetThisDevice(); await supabase.auth.signOut(); }}
                className="flex items-center gap-2 text-sm font-medium text-red-600 hover:underline dark:text-red-400"
              >
                <LogOut className="size-4" />{tr('Sign out')}
              </button>
              <DeleteAccount me={me} avatarPath={profile?.avatar_path ?? null} />
            </Section>
          </>
        )}
      </div>
    </div>
  );
}

function Rows({ children }: { children: ReactNode }) {
  return <div className="divide-y divide-zinc-100 overflow-hidden rounded-2xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">{children}</div>;
}

function Row({ page, to, icon, title, text }: { page?: Page; to?: string; icon: ReactNode; title: string; text: string }) {
  return (
    <Link to={to ?? `/settings?page=${page}`} className="flex items-center gap-4 px-4 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-900">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300 [&_svg]:size-5">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block truncate text-xs text-zinc-500">{text}</span>
      </span>
      <ChevronRight className="size-4 text-zinc-400" />
    </Link>
  );
}

function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-zinc-200 p-5 dark:border-zinc-800">
      {title && <h3 className="mb-4 text-sm font-semibold text-zinc-500">{title}</h3>}
      {children}
    </section>
  );
}
