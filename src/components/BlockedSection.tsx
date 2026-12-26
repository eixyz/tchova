import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useChat } from '../chat/ChatProvider';
import type { Profile } from '../lib/types';
import { Avatar } from './Avatar';
import { useToast } from './Toast';
import { tr } from '../lib/i18n';

/** People I blocked, with Unblock. */
export function BlockedSection() {
  const { blocked, setBlocked } = useChat();
  const toast = useToast();
  const [people, setPeople] = useState<Profile[]>([]);
  const ids = [...blocked].sort().join(',');

  useEffect(() => {
    if (!ids) return setPeople([]);
    supabase.from('profiles').select('*').in('id', ids.split(',')).then(({ data }) => setPeople((data as Profile[]) ?? []));
  }, [ids]);

  if (blocked.size === 0) {
    return <p className="text-sm text-zinc-500">{tr('You haven’t blocked anyone. To block someone, open their profile from a chat.')}</p>;
  }
  return (
    <ul className="space-y-1">
      {people.map((p) => (
        <li key={p.id} className="flex items-center gap-3">
          <Avatar name={p.display_name} seed={p.id} path={p.avatar_path} size="sm" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{p.display_name}</span>
            <span className="block truncate text-xs text-zinc-500">@{p.username}</span>
          </span>
          <button
            className="btn-secondary px-3 py-1.5"
            onClick={async () => {
              const err = await setBlocked(p.id, false);
              toast(err ?? tr('{0} is unblocked', p.display_name), err ? 'error' : 'success');
            }}
          >
            {tr('Unblock')}
          </button>
        </li>
      ))}
    </ul>
  );
}
