// 寫一句原因／意見再送出的小彈窗；attachKey 有給就能附圖
import { useState, type ChangeEvent } from 'react';
import {
  attachmentProblem,
  AttachmentButton,
  AttachmentGrid,
  AttachmentHint,
  clearAttachments,
  pasteInto,
  uploadAttachments,
} from '../../../shared/attachments';
import { L, t } from '../../../shared/i18n';
import { Modal } from '../../../shared/ui/modal';

export interface ReasonRequest {
  title: string;
  label: string;
  placeholder?: string;
  confirm: string;
  emptyText: string;
  maxLength?: number;
  /** 沿用舊版的表單 id */
  formId?: string;
  danger?: boolean;
  attachKey?: string;
  project?: string;
  /** 沿用舊版的 id（input、錯誤列）與按鈕屬性 */
  ids?: { input: string; error?: string; button: 'data-rj' | 'data-jx' };
  submit: (reason: string, fileIds: string[] | null) => Promise<void>;
}

export function ReasonModal({ request, onClose }: { request: ReasonRequest; onClose: () => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const key = request.attachKey;
  const close = () => {
    if (key) clearAttachments(key);
    onClose();
  };
  async function send() {
    const reason = text.trim();
    const problem = !reason ? request.emptyText : key ? attachmentProblem(key) : '';
    if (problem) return setError(problem);
    setBusy(true);
    setError('');
    try {
      const fileIds = key ? await uploadAttachments(key, request.project || 'all') : null;
      await request.submit(reason, fileIds);
      close();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  const inputId = request.ids?.input ?? 'reason-input';
  const input = {
    id: inputId,
    rows: 3,
    maxLength: request.maxLength ?? 500,
    placeholder: request.placeholder,
    'data-testid': 'reason-input',
    autoFocus: true,
    value: text,
    disabled: busy,
    onChange: (e: ChangeEvent<HTMLTextAreaElement>) => setText(e.target.value),
  };
  const foot = (
    <>
      <button
        type="button"
        className="btn"
        {...(request.ids ? { [request.ids.button]: '0' } : {})}
        onClick={close}
        disabled={busy}
      >
        {t('取消')}
      </button>
      <button
        type="button"
        className={request.danger ? 'btn danger' : 'btn primary'}
        {...(request.ids ? { [request.ids.button]: '1' } : {})}
        data-testid="reason-submit"
        disabled={busy}
        onClick={() => void send()}
      >
        {busy ? L('送出中…', 'Sending…') : request.confirm}
      </button>
    </>
  );
  return (
    <Modal
      title={request.title}
      size={key ? 'form' : 'narrow'}
      className="confirm-root"
      onClose={close}
      foot={foot}
    >
      <form
        id={request.formId}
        onSubmit={e => {
          e.preventDefault();
          void send();
        }}
      >
        {key ? (
          // 附圖的版面照舊版：附件格在上、文字框、底列 📎 與提示
          <div className="field">
            <label className="field-label" htmlFor={inputId}>
              {request.label}
            </label>
            <div className="att-box">
              <AttachmentGrid itemKey={key} />
              <textarea {...input} className="inl-text" onPaste={e => pasteInto(key, e)} />
              <div className="att-bar">
                <AttachmentButton itemKey={key} />
                <AttachmentHint desk={t('Enter 換行 · 可直接貼上截圖')} />
              </div>
            </div>
          </div>
        ) : (
          <label className="field">
            <span className="field-label">{request.label}</span>
            <textarea {...input} />
          </label>
        )}
      </form>
      <p className="error" role="alert" id={request.ids?.error}>
        {error}
      </p>
    </Modal>
  );
}
