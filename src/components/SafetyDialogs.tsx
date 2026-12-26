import { useState } from 'react';
import { Ban, Flag } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { errorMessage } from '../lib/errors';
import { useChat } from '../chat/ChatProvider';
import { Modal, ConfirmModal } from './Modal';
import { useToast } from './Toast';
import { tr } from '../lib/i18n';

const REASONS = [
  { value: 'harassment', label: 'Harassment or bullying' },
  { value: 'inappropriate', label: 'Inappropriate or offensive content' },
  { value: 'spam', label: 'Spam or scam' },
  { value: 'other', label: 'Something else' },
] as const;

/** Report a person, or one of their messages, to the Tchova admins. */
export function ReportDialog({ userId, messageId, name, onClose, offerBlock = true, context }: {
  userId: string | null;
  messageId?: string | null;
  name: string;
  onClose: () => void;
  offerBlock?: boolean;
  /** Added to the report, e.g. the text of a status. */
  context?: string;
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
      report_details: context ? `${context}\n${details}`.slice(0, 1000) : details,
    });
    if (error) {
      setBusy(false);
      toast(errorMessage(error));
      return;
    }
    if (alsoBlock && userId) await setBlocked(userId, true);
    toast(alsoBlock ? tr('Thanks. Reported and blocked.') : tr('Thanks. The Tchova team will look at it.'), 'success');
    onClose();
  }

  return (
    <Modal
      title={messageId ? tr('Report message') : tr('Report {0}', name)}
      onClose={onClose}
      footer={(
        <>
          <button className="btn-secondary" onClick={onClose}>{tr('Cancel')}</button>
          <button className="btn-danger" disabled={!reason || busy} onClick={send}>
            <Flag className="size-4" />{' '}{tr('Report')}
          </button>
        </>
      )}
    >
      <p className="mb-3 text-sm text-zinc-600 dark:text-zinc-400">
        {messageId
          ? tr('The Tchova admins will see this message from {0} and your note. {1} is not told who reported it.', name, name)
          : tr('The Tchova admins will look at {0}’s account. {1} is not told who reported it.', name, name)}
      </p>
      <fieldset className="space-y-1.5">
        <legend className="label">{tr('What’s wrong?')}</legend>
        {REASONS.map((r) => (
          <label key={r.value} className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition ${
            reason === r.value ? 'border-brand-600 bg-brand-50 dark:bg-brand-950' : 'border-zinc-200 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900'
          }`}>
            <input type="radio" name="reason" value={r.value} checked={reason === r.value} onChange={() => setReason(r.value)} className="accent-brand-700" />
            {tr(r.label)}
          </label>
        ))}
      </fieldset>
      <label className="label mt-4" htmlFor="report-details">{tr('Anything else? (optional)')}</label>
      <textarea id="report-details" className="input min-h-20" maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} />
      {canBlock && (
        <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={alsoBlock} onChange={(e) => setAlsoBlock(e.target.checked)} className="size-4 accent-brand-700" />
          {tr('Also block')}{' '}{name}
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
      title={isBlocked ? tr('Unblock {0}?', name) : tr('Block {0}?', name)}
      text={isBlocked
        ? tr('You and {0} will be able to message each other again and play games together.', name)
        : tr('{0} won’t be able to message you in your chat or start games with you, and you won’t get notifications from them. In groups, their messages are hidden for you. They are not told.', name)}
      confirmLabel={isBlocked ? tr('Unblock') : tr('Block')}
      danger={!isBlocked}
      onConfirm={async () => {
        const err = await setBlocked(userId, !isBlocked);
        toast(err ?? (isBlocked ? tr('{0} is unblocked', name) : tr('{0} is blocked', name)), err ? 'error' : 'success');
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
          <Ban className="size-4" /> {blocked.has(userId) ? tr('Unblock') : tr('Block')}
        </button>
        <button className="btn-secondary justify-center text-red-600 dark:text-red-400" onClick={() => setOpen('report')}>
          <Flag className="size-4" />{' '}{tr('Report')}
        </button>
      </div>
      {open === 'report' && <ReportDialog userId={userId} name={name} onClose={() => setOpen(null)} />}
      {open === 'block' && <BlockDialog userId={userId} name={name} onClose={() => setOpen(null)} />}
    </>
  );
}
