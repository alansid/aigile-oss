// [需確認] 在講一張等我決定的決策卡：這裡只留言或先放著，要決定到卡上按（舊版 quickHtml 的決策卡分支）
import { useRef, useState } from 'react';
import { api } from '../api/api';
import { inlineAttachments, uploadAttachments, AttachmentHint, pasteInto } from '../attachments';
import { L, t } from '../i18n';
import { useLive } from '../live';
import { toast } from '../ui/toast';
import type { DecisionCardRef } from './quick-reply';
import type { AuthMessage } from './types';

interface Props {
  message: AuthMessage;
  card: DecisionCardRef;
  onOpenCard?: (cardId: string) => void;
  onSent?: () => void;
}

export function DecisionNote({ message, card, onOpenCard, onSent }: Props) {
  const live = useLive();
  const key = `q:${message.messageId}` as const;
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef<string | null>(null);
  const filled = !!note.trim() || inlineAttachments.hasFiles(key);

  if (card.deferred)
    return (
      <div className="auth-row quick" data-q-root={message.messageId}>
        <p className="small muted">
          {L(
            `決策卡 ${card.cardId} 暫緩中。要繼續請到「工作」打開決策卡按「恢復」。`,
            `Decision card ${card.cardId} is on hold. Open it under Work and press Resume.`,
          )}
        </p>
      </div>
    );

  async function send(hold: boolean) {
    if (busy || (!hold && !filled)) return;
    setBusy(true);
    setError('');
    try {
      const fileIds = await uploadAttachments(key, message.project || 'all');
      const files = fileIds ? { fileIds } : {};
      if (hold)
        await api(`/api/cards/${encodeURIComponent(card.cardId)}/defer`, {
          method: 'POST',
          body: { reason: note.trim(), version: card.version, ...files },
        });
      else
        await api('/api/messages', {
          method: 'POST',
          body: {
            text: `[回覆] ${card.cardId}（決策意見）：${note.trim()}`,
            requestId:
              (requestId.current ??= `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`),
            replyToMessageId: message.messageId,
            cardId: card.cardId,
            recipientIds: message.author ? [message.author.participantId] : [],
            ...files,
          },
        });
      requestId.current = null;
      setNote('');
      inlineAttachments.clear?.(key);
      live?.pullSoon();
      toast(t(hold ? '已暫緩，決策卡已移出「要你處理」' : '已送出'));
      onSent?.();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-row quick" data-q-root={message.messageId}>
      <p className="small muted">
        {L(
          `這是決策卡 ${card.cardId} 的說明；要決定請到`,
          `This explains decision card ${card.cardId}; decide on the `,
        )}
        <button type="button" className="link small" onClick={() => onOpenCard?.(card.cardId)}>
          {t('決策卡')}
        </button>
        {L('。', '.')}
      </p>
      <div className="att-box">
        {inlineAttachments.renderGrid?.(key)}
        <textarea
          className="inl-text"
          rows={2}
          maxLength={1500}
          data-att-key={key}
          placeholder={t('想說什麼都可以寫在這裡')}
          aria-label={t('輸入想法')}
          data-q-text={message.messageId}
          value={note}
          onChange={e => setNote(e.target.value)}
          onPaste={e => pasteInto(key, e)}
        />
        <div className="att-bar">
          {inlineAttachments.renderPickButton?.(key)}
          <AttachmentHint desk={t('Enter 只留言 · Shift+Enter 換行 · 可直接貼上截圖')} />
        </div>
      </div>
      <div className="inl-actions">
        <button
          type="button"
          className="btn small"
          data-q-hold
          disabled={busy}
          onClick={() => void send(true)}
        >
          {t('先放著')}
        </button>
        <button
          type="button"
          className="btn small primary"
          data-q-send={message.messageId}
          disabled={busy || !filled}
          onClick={() => void send(false)}
        >
          {busy ? t('送出中…') : t('只留言，不決定')}
        </button>
      </div>
      <p className="muted small inl-note">
        {t('留言會通知提案人；先放著會移出「要你處理」，之後可在工作頁恢復。')}
      </p>
      {error && (
        <p className="error small" role="alert">
          {L(
            `送出失敗：${error}（內容還在，可以再試一次）`,
            `Send failed: ${error} (your text is still here)`,
          )}
        </p>
      )}
    </div>
  );
}
