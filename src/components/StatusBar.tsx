import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useMe } from '../auth/AuthProvider';
import { groupStatuses, useStatuses } from '../chat/status';
import { displayName } from '../lib/format';
import { tr } from '../lib/i18n';
import { Avatar } from './Avatar';
import { StatusComposer } from './StatusComposer';
import { StatusViewer } from './StatusViewer';

/** Row of status circles above the chats. A coloured ring means something new. */
export function StatusBar() {
  const { id: me, profile } = useMe();
  const { mine, others } = groupStatuses(useStatuses(), me);
  const [composing, setComposing] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  if (!profile) return null;

  return (
    <div className="scroll-thin flex gap-3 overflow-x-auto px-4 pt-1 pb-3" aria-label={tr('Status')}>
      <div className="relative w-16 shrink-0 text-center">
        <button onClick={() => (mine ? setViewing(me) : setComposing(true))} className="mx-auto block rounded-full"
          aria-label={mine ? tr('See my status') : tr('Add a status')}>
          <Ring on={!!mine} fresh={false}><Avatar name={profile.display_name} seed={me} path={profile.avatar_path} size="lg" /></Ring>
        </button>
        <button onClick={() => setComposing(true)} aria-label={tr('Add a status')}
          className="absolute top-10 right-0 flex size-6 items-center justify-center rounded-full bg-brand-700 text-white ring-2 ring-white dark:ring-zinc-950">
          <Plus className="size-4" />
        </button>
        <span className="mt-1 block truncate text-xs text-zinc-600 dark:text-zinc-400">{tr('Mine')}</span>
      </div>
      {others.map((g) => (
        <button key={g.user_id} onClick={() => setViewing(g.user_id)} className="w-16 shrink-0 text-center"
          aria-label={tr('Status of {0}', displayName(g.profile))}>
          <Ring on fresh={g.unseen}><Avatar name={displayName(g.profile)} seed={g.user_id} path={g.profile?.avatar_path} size="lg" /></Ring>
          <span className={`mt-1 block truncate text-xs ${g.unseen ? 'font-semibold' : 'text-zinc-600 dark:text-zinc-400'}`}>{displayName(g.profile).split(' ')[0]}</span>
        </button>
      ))}
      {composing && <StatusComposer onClose={() => setComposing(false)} />}
      {viewing && <StatusViewer start={viewing} onClose={() => setViewing(null)} onAdd={() => { setViewing(null); setComposing(true); }} />}
    </div>
  );
}

function Ring({ on, fresh, children }: { on: boolean; fresh: boolean; children: React.ReactNode }) {
  return (
    <span className={`inline-flex rounded-full p-[3px] ${!on ? '' : fresh ? 'bg-gradient-to-tr from-accent-400 via-brand-400 to-brand-700' : 'bg-zinc-300 dark:bg-zinc-700'}`}>
      <span className="inline-flex rounded-full bg-white p-[2px] dark:bg-zinc-950">{children}</span>
    </span>
  );
}
