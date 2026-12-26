import { useState } from 'react';
import { Users } from 'lucide-react';
import { avatarUrl } from '../lib/storage';
import { initials } from '../lib/format';
import { tr } from '../lib/i18n';

const COLORS = [
  'bg-rose-500', 'bg-orange-500', 'bg-amber-500', 'bg-lime-600', 'bg-emerald-600',
  'bg-teal-600', 'bg-sky-600', 'bg-indigo-500', 'bg-violet-500', 'bg-fuchsia-600',
];

function colorFor(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return COLORS[Math.abs(h) % COLORS.length];
}

type Props = {
  name: string;
  seed: string;
  path?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  online?: boolean;
  group?: boolean;
};

const SIZES = {
  xs: 'size-6 text-[10px]',
  sm: 'size-8 text-xs',
  md: 'size-11 text-sm',
  lg: 'size-14 text-lg',
  xl: 'size-24 text-3xl',
};

export function Avatar({ name, seed, path, size = 'md', online, group }: Props) {
  const url = avatarUrl(path);
  const [failed, setFailed] = useState<string | null>(null);
  const showImage = url && failed !== url;

  return (
    <span className={`relative inline-flex shrink-0 ${SIZES[size]}`}>
      {showImage ? (
        <img src={url} alt="" onError={() => setFailed(url)} className="size-full rounded-full object-cover" />
      ) : (
        <span className={`flex size-full items-center justify-center rounded-full font-semibold text-white ${colorFor(seed)}`} aria-hidden>
          {group ? <Users className="size-1/2" /> : initials(name)}
        </span>
      )}
      {online && (
        <span
          className="absolute right-0 bottom-0 size-[28%] min-h-2.5 min-w-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-zinc-950"
          title={tr('Online')}
        />
      )}
    </span>
  );
}
