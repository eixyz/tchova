import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Eye, Flag, LoaderCircle, Plus, SendHorizontal, Trash2, X } from 'lucide-react';
import { useMe } from '../auth/AuthProvider';
import { deleteStatus, groupStatuses, STATUS_BG, statusPhotoUrl, useStatuses, viewStatus, wasSeen, type Status, type StatusGroup } from '../chat/status';
import { supabase } from '../lib/supabase';
import { errorMessage } from '../lib/errors';
import { displayName, formatDayLabel, formatTime } from '../lib/format';
import { tr } from '../lib/i18n';
import type { Profile } from '../lib/types';
import { Avatar } from './Avatar';
import { ReportDialog } from './SafetyDialogs';
import { useToast } from './Toast';

const SHOW_MS = 6000;
type Viewer = { viewer_id: string; emoji: string | null; profile: Profile | null };

/** Plays statuses one after the other. Tap right or left to move, hold to pause. */
export function StatusViewer({ start, onClose, onAdd }: { start: string; onClose: () => void; onAdd: () => void }) {
  const { id: me } = useMe();
  const toast = useToast();
  const all = useStatuses();
  // The order is fixed when the viewer opens; seeing one must not reshuffle it.
  const [order] = useState<string[]>(() => {
    const { others } = groupStatuses(all, me);
    return start === me ? [me] : others.map((g) => g.user_id);
  });
  const groups = groupStatuses(all, me);
  const find = (id: string): StatusGroup | undefined => (id === me ? groups.mine ?? undefined : groups.others.find((g) => g.user_id === id));
  const [who, setWho] = useState(start);
  const [index, setIndex] = useState(() => {
    const first = find(start)?.items.findIndex((s) => !wasSeen(s.id)) ?? 0;
    return start === me || first < 0 ? 0 : first;
  });
  const group = find(who);
  const s: Status | undefined = group?.items[Math.min(index, group.items.length - 1)];
  const mine = who === me;

  const [held, setHeld] = useState(false);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState('');
  const [viewers, setViewers] = useState<Viewer[] | null>(null);
  const [showViewers, setShowViewers] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [ready, setReady] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const paused = held || typing || showViewers || reporting || !ready;

  const close = useRef(onClose);
  close.current = onClose;

  const go = useCallback((step: 1 | -1) => {
    setProgress(0);
    setText('');
    if (!group) return close.current();
    const next = Math.min(index, group.items.length - 1) + step;
    if (next >= 0 && next < group.items.length) return setIndex(next);
    const at = order.indexOf(who) + step;
    if (at < 0) return setIndex(0);
    if (at >= order.length) return close.current();
    setWho(order[at]);
    setIndex(0);
  }, [group, index, order, who]);
  const goRef = useRef(go);
  goRef.current = go;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
      if (document.activeElement?.tagName === 'INPUT') return;
      if (e.key === 'ArrowRight') goRef.current(1);
      if (e.key === 'ArrowLeft') goRef.current(-1);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // Everything of this person was deleted or expired meanwhile.
  useEffect(() => { if (!s) close.current(); }, [s]);

  const id = s?.id, path = s?.photo_path;
  useEffect(() => {
    if (!id) return;
    setProgress(0);
    setUrl(null);
    setReady(!path);
    setViewers(null);
    let gone = false;
    if (!mine) void viewStatus(id);
    else supabase.from('status_views').select('viewer_id, emoji, profile:profiles!status_views_viewer_id_fkey (*)').eq('status_id', id).order('created_at', { ascending: false })
      .then(({ data }) => { if (!gone) setViewers((data ?? []) as unknown as Viewer[]); });
    if (path) statusPhotoUrl(path).then((u) => { if (!gone) { setUrl(u); if (!u) setReady(true); } });
    return () => { gone = true; };
  }, [id, path, mine]);

  useEffect(() => {
    if (paused || !id) return;
    let last = performance.now(), raf = 0;
    const tick = (now: number) => {
      const d = now - last;
      last = now;
      setProgress((p) => p + d / SHOW_MS);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [paused, id]);
  useEffect(() => { if (progress >= 1) goRef.current(1); }, [progress]);

  if (!s || !group) return null;
  const name = mine ? tr('My status') : displayName(group.profile);

  async function reply() {
    const body = text.trim();
    if (!body || !s) return;
    const { data: conv, error } = await supabase.rpc('get_or_create_dm', { other_user: who });
    if (error) return toast(errorMessage(error));
    const quote = s.body ? `“${s.body.length > 80 ? `${s.body.slice(0, 80)}…` : s.body}”` : '📷';
    const { error: e2 } = await supabase.from('messages').insert({ conversation_id: conv, body: `↩️ Status: ${quote}\n${body}` });
    if (e2) return toast(errorMessage(e2));
    setText('');
    setTyping(false);
    (document.activeElement as HTMLElement | null)?.blur();
    toast(tr('Reply sent to your chat'), 'success');
  }

  async function react(emoji: string) {
    const res = await viewStatus(s!.id, emoji);
    if (res?.error) toast(errorMessage(res.error));
    else toast(tr('{0} sent to {1}', emoji, name.split(' ')[0]), 'success');
  }

  async function remove() {
    try { await deleteStatus(me, s!); setProgress(0); } catch (e) { toast(errorMessage(e)); }
  }

  const icon = 'flex size-10 items-center justify-center rounded-full text-white hover:bg-white/15';

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={tr('Status of {0}', name)}
      className="fixed inset-0 z-40 flex animate-fade-in justify-center bg-black">
      <div className={`relative flex w-full max-w-lg flex-col pt-[env(safe-area-inset-top)] pb-[max(env(safe-area-inset-bottom),var(--keyboard,0px))] ${s.photo_path ? 'bg-black' : `bg-gradient-to-br ${STATUS_BG[s.bg % STATUS_BG.length]}`}`}>
        <div className="flex gap-1 px-3 pt-3">
          {group.items.map((x, i) => (
            <span key={x.id} className="h-1 flex-1 overflow-hidden rounded-full bg-white/30">
              <span className="block h-full bg-white" style={{ width: `${(x.id === s.id ? Math.min(1, progress) : i < index ? 1 : 0) * 100}%` }} />
            </span>
          ))}
        </div>
        <div className="z-10 flex items-center gap-3 px-3 py-2 text-white">
          <Avatar name={displayName(group.profile)} seed={group.user_id} path={group.profile?.avatar_path} size="sm" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">{name}</span>
            <span className="block text-xs text-white/75">{formatDayLabel(s.created_at)}, {formatTime(s.created_at)}</span>
          </span>
          {mine ? (
            <>
              <button className={icon} onClick={onAdd} aria-label={tr('Add a status')}><Plus className="size-5" /></button>
              <button className={icon} onClick={remove} aria-label={tr('Delete status')} title={tr('Delete status')}><Trash2 className="size-5" /></button>
            </>
          ) : (
            <button className={icon} onClick={() => setReporting(true)} aria-label={tr('Report')} title={tr('Report')}><Flag className="size-4" /></button>
          )}
          <button className={icon} onClick={onClose} aria-label={tr('Close')}><X className="size-5" /></button>
        </div>

        <div className="relative flex min-h-0 flex-1 items-center justify-center select-none">
          {s.photo_path ? (
            <>
              {url ? <img src={url} alt={s.body ?? ''} draggable={false} onLoad={() => setReady(true)} onError={() => setReady(true)} className="max-h-full max-w-full object-contain" />
                : ready ? <p className="text-sm text-white/70">{tr('Image unavailable')}</p> : <LoaderCircle className="size-7 animate-spin text-white/70" />}
              {s.body && <p className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-5 pt-10 pb-4 text-center text-[15px] whitespace-pre-wrap text-white">{s.body}</p>}
            </>
          ) : (
            <p className={`max-h-full overflow-hidden px-8 text-center font-semibold break-words whitespace-pre-wrap text-white ${(s.body?.length ?? 0) > 140 ? 'text-lg' : 'text-2xl'}`}>{s.body}</p>
          )}
          <Tap dir={-1} setHeld={setHeld} go={go} label={tr('Previous')} className="left-0 w-1/3" />
          <Tap dir={1} setHeld={setHeld} go={go} label={tr('Next')} className="right-0 w-2/3" />
        </div>

        {mine ? (
          <div className="px-3 py-3 text-white">
            <button className="mx-auto flex items-center gap-2 rounded-full bg-black/25 px-4 py-2 text-sm font-medium" onClick={() => setShowViewers((v) => !v)} aria-expanded={showViewers}>
              <Eye className="size-4" />{viewers === null ? '…' : viewers.length === 1 ? tr('Seen by 1 person') : tr('Seen by {0} people', viewers.length)}
            </button>
            {showViewers && viewers && (
              <ul className="scroll-thin mt-3 max-h-56 space-y-2 overflow-y-auto rounded-2xl bg-black/40 p-3">
                {viewers.length === 0 && <li className="text-center text-sm text-white/70">{tr('Nobody yet')}</li>}
                {viewers.map((v) => (
                  <li key={v.viewer_id} className="flex items-center gap-3 text-sm">
                    <Avatar name={displayName(v.profile)} seed={v.viewer_id} path={v.profile?.avatar_path} size="sm" />
                    <span className="flex-1 truncate">{displayName(v.profile)}</span>
                    {v.emoji && <span className="text-xl">{v.emoji}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <div className="space-y-2 px-3 py-3">
            {!text && (
              <div className="flex justify-center gap-2">
                {['❤️', '😂', '😮', '😢', '👏', '🔥'].map((e) => (
                  <button key={e} onClick={() => react(e)} aria-label={tr('React {0}', e)} className="flex size-11 items-center justify-center rounded-full bg-black/25 text-2xl transition active:scale-90">{e}</button>
                ))}
              </div>
            )}
            <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void reply(); }}>
              <input value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)}
                placeholder={tr('Reply to {0}…', name.split(' ')[0])}
                className="min-w-0 flex-1 rounded-full bg-black/30 px-4 py-2.5 text-white outline-none placeholder:text-white/60" />
              {text.trim() && (
                <button className="flex size-11 shrink-0 items-center justify-center rounded-full bg-white text-brand-800" aria-label={tr('Send')} onPointerDown={(e) => e.preventDefault()}>
                  <SendHorizontal className="size-5" />
                </button>
              )}
            </form>
          </div>
        )}
      </div>
      {reporting && (
        <ReportDialog userId={who} name={name} context={`[Status] ${s.photo_path ? '[photo] ' : ''}${s.body ?? ''}`} onClose={() => setReporting(false)} />
      )}
    </div>,
    document.body,
  );
}

/** Half of the screen: a short tap moves, holding pauses. */
function Tap({ dir, setHeld, go, label, className }: { dir: 1 | -1; setHeld: (h: boolean) => void; go: (d: 1 | -1) => void; label: string; className: string }) {
  const down = useRef(0);
  return (
    <button type="button" aria-label={label} tabIndex={-1} className={`absolute inset-y-0 ${className} cursor-default touch-none`}
      onPointerDown={() => { down.current = performance.now(); setHeld(true); }}
      onPointerUp={() => setHeld(false)} onPointerCancel={() => setHeld(false)} onPointerLeave={() => setHeld(false)}
      onContextMenu={(e) => e.preventDefault()}
      onClick={() => { if (performance.now() - down.current < 300) go(dir); }} />
  );
}
