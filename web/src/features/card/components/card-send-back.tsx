// 卡片輸入區的「退回」分頁（舊版 composerHtml／composeSubmit 的 back）：原因＋截圖，退回後附件存成卡片附件
import { useState, type DragEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { keys } from '../../../shared/api/keys';
import {
  addFiles,
  AttachmentButton,
  AttachmentGrid,
  AttachmentHint,
  attachmentProblem,
  attachmentsOf,
  clearAttachments,
  pasteInto,
  uploadCardAttachments,
  useAttachments,
} from '../../../shared/attachments';
import { CardPicker } from '../../../shared/card-pick';
import { L } from '../../../shared/i18n';
import { toast } from '../../../shared/ui/toast';
import type { CardDetail } from '../types';

/** 上一棒是誰：卡片紀錄裡最近一次交接 */
function previousHand(card: CardDetail) {
  for (const entry of card.log ?? []) {
    const m = /^交接 (.+?) → (.+?)：/.exec(entry.text); // i18n-ok：比對伺服器紀錄
    if (m) return m[1];
  }
  return card.owner?.name ?? '';
}

interface Props {
  card: CardDetail;
  active: boolean;
  /** 錯誤顯示在輸入區底下共用的那一行 */
  onError: (message: string) => void;
}

export function CardSendBack({ card, active, onError: setError }: Props) {
  const qc = useQueryClient();
  const key = `r:${card.cardId}`;
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  /** 卡片已退回、附件沒存上：只重試附件 */
  const [retry, setRetry] = useState('');
  const attached = useAttachments(key).items.length > 0;
  const previous = previousHand(card) || L('上一棒', 'the previous owner');

  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: keys.cardDetail(card.cardId) }),
      qc.invalidateQueries({ queryKey: keys.cards() }),
    ]);

  async function send() {
    const text = reason.trim();
    setError('');
    if (!text) return setError(L('請寫退回原因', 'Please write a reason for sending it back'));
    const problem = attachmentProblem(key);
    if (problem) return setError(problem);
    setBusy(true);
    try {
      await api(`/api/cards/${encodeURIComponent(card.cardId)}/reject`, {
        method: 'POST',
        body: { reason: text, version: card.version },
      });
      setReason('');
      try {
        if (attachmentsOf(key).items.length) await uploadCardAttachments(key, card.project, card.cardId);
        clearAttachments(key);
        toast(L('已退回', 'Sent back'));
      } catch (err) {
        const why = (err as Error).message;
        const message = L(`已退回，但附件沒存上：${why}`, `Sent back, but the files were not saved: ${why}`);
        setRetry(message);
        toast(message);
      }
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function sendFiles() {
    setBusy(true);
    try {
      await uploadCardAttachments(key, card.project, card.cardId);
      clearAttachments(key);
      setRetry('');
      toast(L('附件已存上', 'Files saved'));
      await refresh();
    } catch (err) {
      const why = (err as Error).message;
      setRetry(L(`附件還是沒存上：${why}`, `The files still were not saved: ${why}`));
    } finally {
      setBusy(false);
    }
  }

  const drop = (event: DragEvent) => {
    event.preventDefault();
    if (event.dataTransfer.files.length) addFiles(key, [...event.dataTransfer.files]);
  };

  return (
    <>
      {retry && attached && (
        <div className="cretry" role="status">
          <span className="small">{retry}</span>
          <button
            type="button"
            className="btn small"
            data-act="att-retry"
            disabled={busy}
            onClick={() => void sendFiles()}
          >
            {busy ? L('上傳中…', 'Uploading…') : L('重試上傳附件', 'Retry uploading files')}
          </button>
        </div>
      )}
      {active && (
        <div className="att-box" data-cdrop={key} onDragOver={e => e.preventDefault()} onDrop={drop}>
          <AttachmentGrid itemKey={key} />
          <div className="inl-field">
            <textarea
              className="inl-text"
              rows={2}
              maxLength={300}
              data-cdraft={key}
              value={reason}
              aria-label={L('退回原因', 'Reason for sending back')}
              placeholder={L(
                '原因：哪裡有問題、要怎麼改（必填）',
                'Reason: what is wrong and how to fix it (required)',
              )}
              onChange={e => setReason(e.target.value)}
              onPaste={e => pasteInto(key, e)}
            />
            <CardPicker project={card.project} selfId={card.cardId} />
          </div>
          <div className="att-bar">
            <AttachmentButton itemKey={key} />
            <AttachmentHint desk={L('可直接貼上或拖進截圖', 'Paste or drag in screenshots')} />
            <button
              type="button"
              className="btn small primary"
              data-act="back-go"
              disabled={busy}
              onClick={() => void send()}
            >
              {busy ? L('送出中…', 'Sending…') : L(`退回給 ${previous}`, `Send back to ${previous}`)}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
