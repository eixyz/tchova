import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { BellOff, Crown, LogOut, MessageCircle, Pencil, UserMinus, UserPlus } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { errorMessage } from '../lib/errors';
import { lastSeen, otherMember } from '../lib/format';
import type { Conversation, Member, Profile } from '../lib/types';
import { useMe } from '../auth/AuthProvider';
import { useChat } from '../chat/ChatProvider';
import { Avatar } from './Avatar';
import { ConfirmModal, Modal } from './Modal';
import { Switch } from './Switch';
import { UserPicker } from './UserPicker';
import { useToast } from './Toast';
import { SafetyButtons } from './SafetyDialogs';
import { Scoreboard } from '../games/Scoreboard';
import { locale, tr } from '../lib/i18n';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-5">
      <h4 className="mb-2 text-xs font-semibold tracking-wide text-zinc-500 uppercase">{title}</h4>
      {children}
    </section>
  );
}

function MuteSwitch({ conv }: { conv: Conversation }) {
  const { muted, setMuted } = useChat();
  const toast = useToast();
  const on = muted.has(conv.id);
  return (
    <label className="mt-4 flex cursor-pointer items-center gap-3 rounded-xl bg-zinc-50 px-3 py-3 dark:bg-zinc-800/50">
      <BellOff className="size-5 text-zinc-500" />
      <span className="flex-1 text-sm">
        {tr('Mute this chat')}
        <span className="block text-xs text-zinc-500">{tr('No notifications from it, on any of your devices.')}</span>
      </span>
      <Switch checked={on} label={tr('Mute this chat')} onChange={async () => { const e = await setMuted(conv.id, !on); if (e) toast(e); }} />
    </label>
  );
}

export function ConversationInfo({ conv, onClose }: { conv: Conversation; onClose: () => void }) {
  return conv.is_group ? <GroupInfo conv={conv} onClose={onClose} /> : <DirectInfo conv={conv} onClose={onClose} />;
}

function DirectInfo({ conv, onClose }: { conv: Conversation; onClose: () => void }) {
  const { id: me } = useMe();
  const { online, conversations } = useChat();
  const other = otherMember(conv, me);
  const p = other?.profile;
  const common = conversations.filter((c) => c.is_group && c.members.some((m) => m.user_id === other?.user_id));
  const memberSince = p ? new Date(p.created_at).toLocaleDateString(locale(), { month: 'long', year: 'numeric' }) : '';

  return (
    <Modal title={tr('Contact info')} onClose={onClose}>
      {p ? (
        <div className="flex flex-col items-center py-4 text-center">
          <Avatar name={p.display_name} seed={p.id} path={p.avatar_path} size="xl" />
          <h3 className="mt-4 text-xl font-semibold">{p.display_name}</h3>
          <p className="text-sm text-zinc-500">@{p.username}</p>
          {p.bio && <p className="mt-3 max-w-xs text-sm whitespace-pre-wrap">{p.bio}</p>}
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
            {online.has(p.id) ? <span className="text-brand-600 dark:text-brand-400">{tr('Online')}</span> : lastSeen(p)}
          </p>
          <p className="mt-1 text-xs text-zinc-500">{tr('Member since')}{' '}{memberSince}</p>
        </div>
      ) : (
        <p className="py-6 text-center text-sm text-zinc-500">{tr('This account was deleted.')}</p>
      )}
      <MuteSwitch conv={conv} />
      <Section title={tr('Game scores')}><Scoreboard conv={conv} /></Section>
      {common.length > 0 && (
        <Section title={tr('Groups in common')}>
          <ul className="space-y-0.5">
            {common.map((c) => (
              <li key={c.id}>
                <Link to={`/c/${c.id}`} onClick={onClose} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-zinc-50 dark:hover:bg-zinc-800/50">
                  <Avatar name={c.title ?? ''} seed={c.id} group size="sm" />
                  <span className="flex-1 truncate text-sm font-medium">{c.title}</span>
                  <span className="text-xs text-zinc-500">{tr('{0} members', c.members.length)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {p && <Section title={tr('Safety')}><SafetyButtons userId={p.id} name={p.display_name} /></Section>}
    </Modal>
  );
}

function GroupInfo({ conv, onClose }: { conv: Conversation; onClose: () => void }) {
  const { id: me } = useMe();
  const { online, refresh } = useChat();
  const navigate = useNavigate();
  const toast = useToast();
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState(conv.title ?? '');
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState<null | { kind: 'leave' } | { kind: 'remove'; member: Member }>(null);
  const [person, setPerson] = useState<Profile | null>(null);

  const myRole = conv.members.find((m) => m.user_id === me)?.role;
  const isAdmin = myRole === 'admin';
  const members = [...conv.members].sort((a, b) =>
    (a.user_id === me ? -1 : b.user_id === me ? 1 : 0)
    || (a.role === b.role ? 0 : a.role === 'admin' ? -1 : 1)
    || (a.profile?.display_name ?? '').localeCompare(b.profile?.display_name ?? ''));

  async function call(fn: string, args: Record<string, unknown>, success?: string) {
    const { error } = await supabase.rpc(fn, args);
    if (error) {
      toast(errorMessage(error));
      return false;
    }
    if (success) toast(success, 'success');
    await refresh();
    return true;
  }

  async function saveTitle() {
    if (title.trim() === conv.title) return setRenaming(false);
    if (await call('rename_group', { conv: conv.id, new_title: title })) setRenaming(false);
  }

  async function leave() {
    if (await call('remove_group_member', { conv: conv.id, target: me })) {
      onClose();
      navigate('/');
    }
  }

  return (
    <>
      <Modal title={tr('Group info')} onClose={onClose} wide>
        <div className="flex flex-col items-center pb-4 text-center">
          <Avatar name={conv.title ?? tr('Group')} seed={conv.id} group size="xl" />
          {renaming ? (
            <form className="mt-4 flex w-full max-w-xs gap-2" onSubmit={(e) => { e.preventDefault(); saveTitle(); }}>
              <input className="input" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} autoFocus />
              <button className="btn-primary" disabled={!title.trim()}>{tr('Save')}</button>
            </form>
          ) : (
            <h3 className="mt-4 flex items-center gap-2 text-xl font-semibold">
              {conv.title}
              {isAdmin && (
                <button className="icon-btn size-7" onClick={() => setRenaming(true)} aria-label={tr('Rename group')}>
                  <Pencil className="size-4" />
                </button>
              )}
            </h3>
          )}
          <p className="text-sm text-zinc-500">{conv.members.length === 1 ? tr('1 member') : tr('{0} members', conv.members.length)}</p>
        </div>

        {isAdmin && (
          adding ? (
            <div className="mb-4 rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm font-medium">{tr('Add people')}</span>
                <button className="text-sm text-brand-700 hover:underline dark:text-brand-400" onClick={() => setAdding(false)}>{tr('Done')}</button>
              </div>
              <UserPicker
                autoFocus
                exclude={new Set(conv.members.map((m) => m.user_id))}
                onPick={(p) => call('add_group_members', { conv: conv.id, member_ids: [p.id] }, tr('{0} was added', p.display_name))}
              />
            </div>
          ) : (
            <button
              className="mb-2 flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-800"
              onClick={() => setAdding(true)}
            >
              <span className="flex size-8 items-center justify-center rounded-full bg-brand-100 text-brand-700 dark:bg-brand-950 dark:text-brand-300">
                <UserPlus className="size-4" />
              </span>
              <span className="text-sm font-medium">{tr('Add people')}</span>
            </button>
          )
        )}

        <ul className="space-y-0.5">
          {members.map((m) => {
            const p = m.profile;
            const isMe = m.user_id === me;
            return (
              <li key={m.user_id} className="group flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-zinc-50 dark:hover:bg-zinc-800/50">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-default"
                  disabled={isMe || !p}
                  onClick={() => p && setPerson(p)}
                >
                <Avatar name={p?.display_name ?? '?'} seed={m.user_id} path={p?.avatar_path} size="sm" online={online.has(m.user_id)} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">
                    {isMe ? tr('You') : p?.display_name ?? tr('Deleted user')}
                  </span>
                  <span className="block truncate text-xs text-zinc-500">
                    {p ? `@${p.username}` : ''}
                  </span>
                </span>
                </button>
                {m.role === 'admin' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                    <Crown className="size-3" />{' '}{tr('Admin')}
                  </span>
                )}
                {isAdmin && !isMe && (
                  <span className="flex gap-0.5 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                    <button
                      className="icon-btn size-8"
                      title={m.role === 'admin' ? tr('Remove as admin') : tr('Make admin')}
                      aria-label={m.role === 'admin' ? tr('Remove as admin') : tr('Make admin')}
                      onClick={() => call('set_member_role', { conv: conv.id, target: m.user_id, new_role: m.role === 'admin' ? 'member' : 'admin' })}
                    >
                      <Crown className="size-4" />
                    </button>
                    <button
                      className="icon-btn size-8 text-red-600 dark:text-red-400"
                      title={tr('Remove from group')}
                      aria-label={tr('Remove from group')}
                      onClick={() => setConfirm({ kind: 'remove', member: m })}
                    >
                      <UserMinus className="size-4" />
                    </button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>

        <MuteSwitch conv={conv} />
        <Section title={tr('Game scores')}><Scoreboard conv={conv} /></Section>

        <button
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
          onClick={() => setConfirm({ kind: 'leave' })}
        >
          <LogOut className="size-4" />{' '}{tr('Leave group')}
        </button>
      </Modal>

      {person && <PersonModal p={person} onClose={() => setPerson(null)} onOpenChat={onClose} />}
      {confirm?.kind === 'leave' && (
        <ConfirmModal
          title={tr('Leave group?')}
          text={tr('You will stop receiving messages from “{0}”.', conv.title ?? '') + (conv.members.length === 1 ? ' ' + tr('You are the last member, so the group will be deleted.') : '')}
          confirmLabel={tr('Leave')}
          danger
          onConfirm={leave}
          onClose={() => setConfirm(null)}
        />
      )}
      {confirm?.kind === 'remove' && (
        <ConfirmModal
          title={tr('Remove from group?')}
          text={tr('{0} will be removed from “{1}”.', confirm.member.profile?.display_name ?? tr('This person'), conv.title ?? '')}
          confirmLabel={tr('Remove')}
          danger
          onConfirm={() => call('remove_group_member', { conv: conv.id, target: confirm.member.user_id })}
          onClose={() => setConfirm(null)}
        />
      )}
    </>
  );
}

/** A group member: message them, block or report. */
function PersonModal({ p, onClose, onOpenChat }: { p: Profile; onClose: () => void; onOpenChat: () => void }) {
  const navigate = useNavigate();
  const toast = useToast();
  const { online } = useChat();
  async function message() {
    const { data, error } = await supabase.rpc('get_or_create_dm', { other_user: p.id });
    if (error) return toast(errorMessage(error));
    onClose();
    onOpenChat();
    navigate(`/c/${data}`);
  }
  return (
    <Modal title={tr('Profile')} onClose={onClose}>
      <div className="flex flex-col items-center py-2 text-center">
        <Avatar name={p.display_name} seed={p.id} path={p.avatar_path} size="xl" />
        <h3 className="mt-3 text-lg font-semibold">{p.display_name}</h3>
        <p className="text-sm text-zinc-500">@{p.username}</p>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          {online.has(p.id) ? <span className="text-brand-600 dark:text-brand-400">{tr('Online')}</span> : lastSeen(p)}
        </p>
      </div>
      <button className="btn-primary mt-3 w-full" onClick={message}>
        <MessageCircle className="size-4" />{' '}{tr('Message')}
      </button>
      <SafetyButtons userId={p.id} name={p.display_name} />
    </Modal>
  );
}
