import { useState } from 'react';
import { useNavigate } from 'react-router';
import { LoaderCircle, Users, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { errorMessage } from '../lib/errors';
import type { Profile } from '../lib/types';
import { useChat } from '../chat/ChatProvider';
import { Modal } from './Modal';
import { UserPicker } from './UserPicker';
import { Avatar } from './Avatar';
import { useToast } from './Toast';
import { tr } from '../lib/i18n';

export function NewChatDialog({ onClose, initialMode = 'direct' }: { onClose: () => void; initialMode?: 'direct' | 'group' }) {
  const [mode, setMode] = useState<'direct' | 'group'>(initialMode);
  const [title, setTitle] = useState('');
  const [picked, setPicked] = useState<Profile[]>([]);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const { refresh } = useChat();
  const toast = useToast();

  async function openDirect(p: Profile) {
    setBusy(true);
    const { data, error } = await supabase.rpc('get_or_create_dm', { other_user: p.id });
    setBusy(false);
    if (error) return toast(errorMessage(error));
    await refresh();
    onClose();
    navigate(`/c/${data}`);
  }

  async function createGroup() {
    setBusy(true);
    const { data, error } = await supabase.rpc('create_group', {
      group_title: title,
      member_ids: picked.map((p) => p.id),
    });
    setBusy(false);
    if (error) return toast(errorMessage(error));
    await refresh();
    onClose();
    navigate(`/c/${data}`);
  }

  function toggle(p: Profile) {
    setPicked((list) => (list.some((x) => x.id === p.id) ? list.filter((x) => x.id !== p.id) : [...list, p]));
  }

  return (
    <Modal
      title={mode === 'direct' ? tr('New chat') : tr('New group')}
      onClose={onClose}
      footer={mode === 'group' ? (
        <>
          <button className="btn-secondary" onClick={() => setMode('direct')}>{tr('Back')}</button>
          <button className="btn-primary" disabled={busy || !title.trim()} onClick={createGroup}>
            {busy && <LoaderCircle className="size-4 animate-spin" />}
            {tr('Create group')}
          </button>
        </>
      ) : undefined}
    >
      {mode === 'direct' ? (
        <div className="space-y-3">
          <button
            onClick={() => setMode('group')}
            className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <span className="flex size-8 items-center justify-center rounded-full bg-brand-100 text-brand-700 dark:bg-brand-950 dark:text-brand-300">
              <Users className="size-4" />
            </span>
            <span className="text-sm font-medium">{tr('New group')}</span>
          </button>
          <UserPicker onPick={openDirect} autoFocus />
          {busy && <p className="text-center text-sm text-zinc-500">{tr('Opening chat…')}</p>}
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <label className="label" htmlFor="group-title">{tr('Group name')}</label>
            <input
              id="group-title"
              className="input"
              maxLength={80}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={tr('e.g. Weekend football')}
              autoFocus
            />
          </div>
          {picked.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {picked.map((p) => (
                <span key={p.id} className="inline-flex items-center gap-1.5 rounded-full bg-zinc-100 py-1 pr-1.5 pl-1 text-sm dark:bg-zinc-800">
                  <Avatar name={p.display_name} seed={p.id} path={p.avatar_path} size="xs" />
                  {p.display_name}
                  <button onClick={() => toggle(p)} aria-label={tr('Remove {0}', p.display_name)} className="rounded-full p-0.5 hover:bg-zinc-200 dark:hover:bg-zinc-700">
                    <X className="size-3.5" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div>
            <span className="label">{tr('Add people')}</span>
            <UserPicker onPick={toggle} selected={new Set(picked.map((p) => p.id))} />
          </div>
        </div>
      )}
    </Modal>
  );
}
