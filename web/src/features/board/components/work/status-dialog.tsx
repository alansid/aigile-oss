import { useState, type FormEvent } from 'react';
import { L } from '../../../../shared/i18n';
import { Modal } from '../../../../shared/ui/modal';

interface Props {
  title: string;
  message: string;
  /** 結案要寫原因 */
  required: boolean;
  submit: (reason: string) => Promise<void>;
  onClose: () => void;
}

export function StatusDialog({ title, message, required, submit, onClose }: Props) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function send(e: FormEvent) {
    e.preventDefault();
    if (required && !reason.trim()) {
      setError(L('請填寫結案原因', 'Enter a reason for closing.'));
      return;
    }
    setBusy(true);
    try {
      await submit(reason.trim());
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal
      title={title}
      size="narrow"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" data-close onClick={onClose}>
            {L('取消', 'Cancel')}
          </button>
          <button
            type="submit"
            className="btn primary"
            form="card-status-form"
            disabled={busy || (required && !reason.trim())}
          >
            {L('確認', 'Confirm')}
          </button>
        </>
      }
    >
      <form id="card-status-form" className="stack" onSubmit={send}>
        <p>{message}</p>
        <label>
          {required ? L('原因（必填）', 'Reason (required)') : L('原因', 'Reason')}
          <textarea
            name="reason"
            rows={3}
            maxLength={500}
            required={required}
            value={reason}
            onChange={e => setReason(e.target.value)}
          />
        </label>
        <p className="error" role="alert">
          {error}
        </p>
      </form>
    </Modal>
  );
}
