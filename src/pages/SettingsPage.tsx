import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  ArrowLeft, Bell, Camera, Check, ChevronRight, CircleHelp, Eye, EyeOff, HardDrive, KeyRound, Languages, LoaderCircle, Lock, LogOut, Monitor, Moon, Pencil, ShieldCheck, Sun, UserPlus, X,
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
import { forgetOtherDevices, forgetThisDevice } from '../lib/push';
import { APP_NAME, APP_VERSION, CONTACT_EMAIL } from '../lib/config';
import { conversationName, formatBytes } from '../lib/format';
import { SERVER_KEEP_DAYS, clearSavedMedia, savedMedia } from '../lib/storage';
import { TEXT_SIZES, getTextSize, setTextSize, type TextSize } from '../lib/textSize';
import { useChat, type NotificationPrefs } from '../chat/ChatProvider';
import { ConfirmModal } from '../components/Modal';
import { DeleteAccount } from '../components/DeleteAccount';
import { BlockedSection } from '../components/BlockedSection';
import { Switch } from '../components/Switch';
import { tr, setLang, useLang, type Lang } from '../lib/i18n';
import { SITE_URL } from '../lib/platform';
import { useUsernameStatus } from './AuthPage';

const MAX_BIO = 140;
type Page = 'profile' | 'invite' | 'notifications' | 'privacy' | 'look' | 'storage' | 'account' | 'about';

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
  const [showPassword, setShowPassword] = useState(false);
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
    privacy: tr('Privacy'), look: tr('Language and appearance'), storage: tr('Storage'), account: tr('Account'), about: tr('Help and about'),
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
              <Row page="notifications" icon={<Bell />} title={tr('Notifications')} text={tr('Messages, reactions, games, muted chats')} />
              <Row page="privacy" icon={<Lock />} title={tr('Privacy')} text={tr('Last seen, blocked people')} />
              <Row page="account" icon={<KeyRound />} title={tr('Account')} text={tr('Email, password, devices, delete account')} />
            </Rows>
            <Rows>
              <Row page="storage" icon={<HardDrive />} title={tr('Storage')} text={tr('Photos and files on this device')} />
              <Row page="about" icon={<CircleHelp />} title={tr('Help and about')} text={`${APP_NAME} ${APP_VERSION}`} />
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
        {known === 'notifications' && <><Section title={tr('This device')}><NotificationsSection /></Section><NotificationChoices me={me} /></>}
        {known === 'storage' && <StoragePart />}
        {known === 'about' && <AboutPart />}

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
            <TextSizePart />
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
            <EmailPart email={session?.user.email ?? ''} pending={session?.user.new_email} />
            <Section title={tr('Password')}>
              <form onSubmit={changePassword} className="flex flex-col gap-2 sm:flex-row sm:items-start">
                <div className="flex-1">
                  <label className="label" htmlFor="s-password">{tr('New password')}</label>
                  <div className="relative">
                  <input
                    id="s-password"
                    type={showPassword ? 'text' : 'password'}
                    className="input pr-11"
                    minLength={8}
                    required
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                    <button type="button" className="icon-btn absolute top-1/2 right-1 size-8 -translate-y-1/2" onClick={() => setShowPassword((x) => !x)} aria-label={showPassword ? tr('Hide password') : tr('Show password')}>
                      {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </div>
                  <p className="mt-1 text-xs text-zinc-500">{tr('At least 8 characters.')}</p>
                </div>
                <button className="btn-secondary sm:mt-6" disabled={savingPassword || newPassword.length < 8}>
                  {savingPassword && <LoaderCircle className="size-4 animate-spin" />}{' '}{tr('Change password')}
                </button>
              </form>
            </Section>
            <OtherDevicesPart />
            <Section>
              <button
                onClick={async () => { await forgetThisDevice(); await supabase.auth.signOut(); }}
                className="flex items-center gap-2 text-sm font-medium text-red-600 hover:underline dark:text-red-400"
              >
                <LogOut className="size-4" />{tr('Sign out')}
              </button>
              <DeleteAccount />
            </Section>
          </>
        )}
      </div>
    </div>
  );
}

function Choice({ title, text, on, onChange }: { title: string; text?: string; on: boolean; onChange: () => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 py-2.5 first:pt-0 last:pb-0">
      <span className="flex-1 text-sm">{title}{text && <span className="block text-xs text-zinc-500">{text}</span>}</span>
      <Switch checked={on} onChange={onChange} label={title} />
    </label>
  );
}

function NotificationChoices({ me }: { me: string }) {
  const { prefs, setPrefs, conversations, muted, setMuted } = useChat();
  const toast = useToast();
  const flip = async (k: keyof NotificationPrefs) => { const e = await setPrefs({ [k]: !prefs[k] }); if (e) toast(e); };
  const quiet = conversations.filter((c) => muted.has(c.id));
  return (
    <>
      <Section title={tr('Notify me about')}>
        <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
          <Choice title={tr('Messages')} on={prefs.messages} onChange={() => flip('messages')} />
          <Choice title={tr('Reactions to my messages')} on={prefs.reactions} onChange={() => flip('reactions')} />
          <Choice title={tr('Games')} text={tr('New games and when it is your turn')} on={prefs.games} onChange={() => flip('games')} />
        </div>
      </Section>
      <Section title={tr('On the lock screen')}>
        <Choice title={tr('Show what the message says')} text={tr('When off, you only see who wrote.')} on={prefs.preview} onChange={() => flip('preview')} />
      </Section>
      <Section title={tr('Muted chats')}>
        {quiet.length === 0
          ? <p className="text-sm text-zinc-500">{tr('None. To mute a chat, open it, tap the name at the top and choose “Mute this chat”.')}</p>
          : (
            <ul className="space-y-3">
              {quiet.map((c) => (
                <li key={c.id} className="flex items-center gap-3 text-sm">
                  <span className="flex-1 truncate">{conversationName(c, me)}</span>
                  <button className="btn-secondary" onClick={async () => { const e = await setMuted(c.id, false); if (e) toast(e); }}>{tr('Unmute')}</button>
                </li>
              ))}
            </ul>
          )}
      </Section>
      <p className="text-center text-xs text-zinc-500">{tr('These choices apply to all your devices.')}</p>
    </>
  );
}

function TextSizePart() {
  const [size, setSize] = useState(getTextSize);
  const names: Record<TextSize, string> = { small: tr('Small'), normal: tr('Normal'), large: tr('Large'), huge: tr('Very large') };
  return (
    <Section title={tr('Message text size')}>
      <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label={tr('Message text size')}>
        {(Object.keys(TEXT_SIZES) as TextSize[]).map((k) => (
          <button key={k} role="radio" aria-checked={size === k} onClick={() => { setTextSize(k); setSize(k); }}
            className={`flex flex-col items-center justify-end gap-1 rounded-xl border px-1 py-2.5 transition ${
              size === k ? 'border-brand-600 bg-brand-50 text-brand-800 dark:bg-brand-950/50 dark:text-brand-200' : 'border-zinc-200 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900'
            }`}>
            <span style={{ fontSize: TEXT_SIZES[k] }} className="leading-none font-medium">A</span>
            <span className="text-xs">{names[k]}</span>
          </button>
        ))}
      </div>
      <div className="mt-3 flex rounded-xl bg-brand-50/70 p-3 dark:bg-zinc-900">
        <p className="rounded-2xl rounded-bl-md bg-white px-3 py-1.5 text-[length:var(--message-size,15px)] leading-snug shadow-xs dark:bg-zinc-800">{tr('Messages look like this.')}</p>
      </div>
    </Section>
  );
}

function StoragePart() {
  const [saved, setSaved] = useState<{ files: number; bytes: number } | null>(null);
  const [asking, setAsking] = useState(false);
  const toast = useToast();
  useEffect(() => { savedMedia().then(setSaved, () => setSaved({ files: 0, bytes: 0 })); }, []);
  return (
    <Section title={tr('Photos and files on this device')}>
      <p className="text-2xl font-semibold">{saved ? formatBytes(saved.bytes) : '…'}</p>
      <p className="text-sm text-zinc-500">{saved && (saved.files === 1 ? tr('1 file') : tr('{0} files', saved.files))}</p>
      <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">{tr('The server deletes files after {0} days. The ones you received stay here, so you can still open them.', SERVER_KEEP_DAYS)}</p>
      <button className="btn-secondary mt-4" disabled={!saved?.files} onClick={() => setAsking(true)}>{tr('Free up space')}</button>
      {asking && (
        <ConfirmModal
          title={tr('Remove files from this device?')}
          text={tr('Files from the last {0} days download again when you open them. Older ones are gone for good.', SERVER_KEEP_DAYS)}
          confirmLabel={tr('Remove files')}
          danger
          onConfirm={async () => {
            try { await clearSavedMedia(); setSaved({ files: 0, bytes: 0 }); toast(tr('Files removed from this device'), 'success'); } catch (e) { toast(errorMessage(e)); }
            setAsking(false);
          }}
          onClose={() => setAsking(false)}
        />
      )}
    </Section>
  );
}

function AboutPart() {
  const item = 'flex items-center justify-between py-3 text-sm first:pt-0 last:pb-0 hover:underline';
  return (
    <>
      <Section title={tr('Help')}>
        <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
          <p className="pb-3 text-sm text-zinc-600 dark:text-zinc-400">{tr('Tap a message to reply, react, forward or delete it. Every game has a ? that explains how to play.')}</p>
          <a className={item} href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(`${APP_NAME} ${APP_VERSION}`)}`}>{tr('Ask for help or suggest something')}<ChevronRight className="size-4 text-zinc-400" /></a>
          <Link className={item} to="/privacy">{tr('Privacy notice')}<ChevronRight className="size-4 text-zinc-400" /></Link>
        </div>
      </Section>
      <p className="text-center text-xs text-zinc-500">{APP_NAME} {APP_VERSION} · {tr('Made by Eloviada')}</p>
    </>
  );
}

function EmailPart({ email, pending }: { email: string; pending?: string }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState(pending ?? '');

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ email: next.trim() }, { emailRedirectTo: SITE_URL });
    setBusy(false);
    if (error) return toast(errorMessage(error));
    setSentTo(next.trim()); setNext(''); setOpen(false);
  }

  return (
    <Section title={tr('Email')}>
      <div className="flex items-center gap-3">
        <p className="min-w-0 flex-1 truncate text-sm">{email}</p>
        {!open && <button className="btn-secondary" onClick={() => setOpen(true)}>{tr('Change')}</button>}
      </div>
      {sentTo && !open && <p className="mt-3 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-900 dark:bg-brand-950/50 dark:text-brand-200">{tr('Open the link we sent to {0} to finish. If your old address got one too, open both. Until then your email stays the same.', sentTo)}</p>}
      {open && (
        <form onSubmit={save} className="mt-4 space-y-3">
          <div>
            <label className="label" htmlFor="s-email">{tr('New email')}</label>
            <input id="s-email" type="email" className="input" required autoComplete="email" value={next} onChange={(e) => setNext(e.target.value)} />
          </div>
          <div className="flex gap-2">
            <button className="btn-primary" disabled={busy || !next.includes('@') || next.trim().toLowerCase() === email.toLowerCase()}>{busy && <LoaderCircle className="size-4 animate-spin" />}{tr('Send link')}</button>
            <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>{tr('Cancel')}</button>
          </div>
        </form>
      )}
    </Section>
  );
}

function OtherDevicesPart() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try {
      const { error } = await supabase.auth.signOut({ scope: 'others' });
      if (error) throw error;
      await forgetOtherDevices();
      toast(tr('Your other devices are signed out'), 'success');
    } catch (e) { toast(errorMessage(e)); }
    setBusy(false);
  }
  return (
    <Section title={tr('Other devices')}>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">{tr('Lost a phone, or signed in on someone else’s computer? Sign out everywhere except here. It can take up to an hour.')}</p>
      <button className="btn-secondary mt-3" disabled={busy} onClick={run}>{busy && <LoaderCircle className="size-4 animate-spin" />}{tr('Sign out other devices')}</button>
    </Section>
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
