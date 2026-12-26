import { useEffect, useState } from 'react';
import { Check, LoaderCircle, Search } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { Profile } from '../lib/types';
import { Avatar } from './Avatar';
import { tr } from '../lib/i18n';

type Props = {
  /** Called when a person is clicked. */
  onPick: (p: Profile) => void;
  selected?: Set<string>;
  /** People who should show as already added. */
  exclude?: Set<string>;
  autoFocus?: boolean;
};

export function UserPicker({ onPick, selected, exclude, autoFocus }: Props) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Profile[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const term = q.trim().replace(/^@/, '');
    if (!term) {
      setResults([]);
      return;
    }
    setSearching(true);
    let cancelled = false;
    const t = setTimeout(async () => {
      const { data } = await supabase.rpc('search_profiles', { q: term });
      if (!cancelled) {
        setResults((data as Profile[]) ?? []);
        setSearching(false);
      }
    }, 200);
    return () => { cancelled = true; clearTimeout(t); };
  }, [q]);

  return (
    <div>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
        <input
          className="input pl-9"
          placeholder={tr('Search by name or @username')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          autoFocus={autoFocus}
        />
        {searching && <LoaderCircle className="absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin text-zinc-400" />}
      </div>
      <ul className="mt-2 space-y-0.5">
        {results.map((p) => {
          const isSelected = selected?.has(p.id);
          const isExcluded = exclude?.has(p.id);
          return (
            <li key={p.id}>
              <button
                type="button"
                disabled={isExcluded}
                onClick={() => onPick(p)}
                className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-zinc-100 disabled:opacity-50 dark:hover:bg-zinc-800"
              >
                <Avatar name={p.display_name} seed={p.id} path={p.avatar_path} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{p.display_name}</span>
                  <span className="block truncate text-xs text-zinc-500">@{p.username}</span>
                </span>
                {isExcluded && <span className="text-xs text-zinc-500">{tr('Already in group')}</span>}
                {isSelected && <Check className="size-5 text-brand-600" />}
              </button>
            </li>
          );
        })}
        {q.trim() && !searching && results.length === 0 && (
          <li className="px-2 py-6 text-center text-sm text-zinc-500">{tr('No one found for “')}{q.trim()}”</li>
        )}
      </ul>
    </div>
  );
}
