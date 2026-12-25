import { useState } from 'react';
import { Ban, Flag } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { errorMessage } from '../lib/errors';
import { useChat } from '../chat/ChatProvider';
import { Modal, ConfirmModal } from './Modal';
import { useToast } from './Toast';

const REASONS = [
  { value: 'harassment', label: 'Harassment or bullying' },
  { value: 'inappropriate', label: 'Inappropriate or offensive content' },
  { value: 'spam', label: 'Spam or scam' },
  { value: 'other', label: 'Something else' },
] as const;

/** Report a person, or one of their messages, to the Tchova admins. */
export function ReportDialog({ userId, messageId, name, onClose, offerBlock = true }: {
  userId: string | null;
  messageId?: string | null;
  name: string;
  onClose: () => void;
  offerBlock?: boolean;
}) {
  const toast = useToast();
  const { blocked, setBlocked } = useChat();
  const [reason, setReason] = useState<string>('');
  const [details, setDetails] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const canBlock = offerBlock && !!userId && !blocked.has(userId);

  async function send() {
    setBusy(true);
    const { error } = await supabase.rpc('report_content', {
      target: messageId ? null : userId,
      msg: messageId ?? null,
      report_reason: reason,
      report_details: details,
    });
    if (error) {
      setBusy(false);
      toast(errorMessage(error));
      return;
    }
    if (alsoBlock && userId) await setBlocked(userId, true);
    toast(alsoBlock ? 'Thanks. Reported and blocked.' : 'Thanks. The Tchova team will look at it.', 'success');
    onClose();
  }

  return (
    <Modal
      title={messageId ? 'Report message' : `Report ${name}`}
      onClose={onClose}
      footer={(
        <>
          <button className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-danger" disabled={!reason || busy} onClick={send}>
            <Flag className="size-4" /> Report
          </button>
        </>
      )}
    >
      <p className="mb-3 text-sm text-zinc-600 dark:text-zinc-400">
        {messageId
          ? `The Tchova admins will see this message from ${name} and your note. ${name} is not told who reported it.`
          : `The Tchova admins will look at ${name}’s account. ${name} is not told who reported it.`}
      </p>
      <fieldset className="space-y-1.5">
        <legend className="label">What’s wrong?</legend>
        {REASONS.map((r) => (
          <label key={r.value} className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition ${
            reason === r.value ? 'border-brand-600 bg-brand-50 dark:bg-brand-950' : 'border-zinc-200 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900'
          }`}>
            <input type="radio" name="reason" value={r.value} checked={reason === r.value} onChange={() => setReason(r.value)} className="accent-brand-700" />
            {r.label}
          </label>
        ))}
      </fieldset>
      <label className="label mt-4" htmlFor="report-details">Anything else? (optional)</label>
      <textarea id="report-details" className="input min-h-20" maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} />
      {canBlock && (
        <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={alsoBlock} onChange={(e) => setAlsoBlock(e.target.checked)} className="size-4 accent-brand-700" />
          Also block {name}
        </label>
      )}
    </Modal>
  );
}

/** Block or unblock, with a short explanation first. */
export function BlockDialog({ userId, name, onClose }: { userId: string; name: string; onClose: () => void }) {
  const toast = useToast();
  const { blocked, setBlocked } = useChat();
  const isBlocked = blocked.has(userId);
  return (
    <ConfirmModal
      title={isBlocked ? `Unblock ${name}?` : `Block ${name}?`}
      text={isBlocked
        ? `You and ${name} will be able to message each other again and play games together.`
        : `${name} won’t be able to message you in your chat or start games with you, and you won’t get notifications from them. In groups, their messages are hidden for you. They are not told.`}
      confirmLabel={isBlocked ? 'Unblock' : 'Block'}
      danger={!isBlocked}
      onConfirm={async () => {
        const err = await setBlocked(userId, !isBlocked);
        toast(err ?? (isBlocked ? `${name} is unblocked` : `${name} is blocked`), err ? 'error' : 'success');
      }}
      onClose={onClose}
    />
  );
}

/** The two buttons under a profile. */
export function SafetyButtons({ userId, name }: { userId: string; name: string }) {
  const { blocked } = useChat();
  const [open, setOpen] = useState<null | 'report' | 'block'>(null);
  return (
    <>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button className="btn-secondary justify-center text-red-600 dark:text-red-400" onClick={() => setOpen('block')}>
          <Ban className="size-4" /> {blocked.has(userId) ? 'Unblock' : 'Block'}
        </button>
        <button className="btn-secondary justify-center text-red-600 dark:text-red-400" onClick={() => setOpen('report')}>
          <Flag className="size-4" /> Report
        </button>
      </div>
      {open === 'report' && <ReportDialog userId={userId} name={name} onClose={() => setOpen(null)} />}
      {open === 'block' && <BlockDialog userId={userId} name={name} onClose={() => setOpen(null)} />}
    </>
  );
}
