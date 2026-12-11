// 快速回覆列：選項、想法與附圖、暫緩、代答確認（舊版 quickHtml）
import { useRef, useState } from 'react';
import { api } from '../api/api';
import type { Participant } from '../api/types';
import {
  AttachmentHint,
  inlineAttachments,
  pasteInto,
  uploadAttachments,
  useAttachments,
} from '../attachments';
import { L, t } from '../i18n';
import { alreadyAnswered } from './already-answered';
import { useLive } from '../live';
import { toast } from '../ui/toast';
import {
  grantAsks,
  grantHead,
  grantLabelPair,
  parseQuestions,
  proxyFor,
  proxyTag,
  questionRecs,
  quickReplyText,
  REC_MARK,
} from './logic';
import { ApprovalsNote, TypedHint } from './answered';
import { DecisionNote } from './decision-note';
import { voidedBatch } from './status';
import type { AuthMe, AuthMessage, FlowNote } from './types';
import { ReplyUndo, useUndoableReply } from '../ui/undo-reply';

const newRequestId = () => `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

interface Props {
  message: AuthMessage;
  me: AuthMe;
  people: Participant[];
  onSent?: () => void;
  decisionCard?: DecisionCardRef;
  onOpenCard?: (cardId: string) => void;
  onFlowNote?: (note?: FlowNote) => void;
  undoReply?: boolean;
}

export interface DecisionCardRef {
  cardId: string;
  version?: number;
  deferred?: boolean;
}

export function QuickReply(props: Props) {
  const { decisionCard, onOpenCard } = props;
  return decisionCard ? (
    <DecisionNote {...props} card={decisionCard} onOpenCard={onOpenCard} />
  ) : (
    <Quick {...props} />
  );
}

function Quick({ message, me, people, onSent, onFlowNote, undoReply }: Props) {
  const live = useLive();
  const undo = useUndoableReply();
  const text = message.text ?? '';
  const key = `q:${message.messageId}` as const;
  const [note, setNote] = useState('');
  const [writing, setWriting] = useState(false);
  const [picks, setPicks] = useState<(string | undefined)[]>([]);
  const [asking, setAsking] = useState<'send' | 'hold' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // 重試沿用同一把，避免重複發文
  const requestId = useRef<string | null>(null);

  const qs = parseQuestions(text);
  const recs = questionRecs(text, qs);
  const grants = qs.length ? [] : grantAsks(text);
  const hasFiles = useAttachments(key).items.length > 0;
  const filled = !!note.trim() || hasFiles;
  const missing = qs.filter((_, i) => !picks[i]).length;
  const textOnly = qs.length === 1 && !!missing && filled;
  const asked = proxyFor(message, me.id);
  const askedNames = asked
    .map(id => people.find(p => p.participantId === id)?.name || id)
    .join(L('、', ', '));

  const sendLabel = !qs.length
    ? grants.length
      ? L(grantLabelPair(grants).zh, grantLabelPair(grants).en)
      : t('同意照辦')
    : textOnly
      ? t('送出想法')
      : missing
        ? qs.length === 1
          ? t('先選一個選項')
          : L(`還有 ${missing} 題未選`, `${missing} questions left`)
        : qs.length > 1
          ? L(`送出 ${qs.length} 題回覆`, `Send ${qs.length} answers`)
          : L(`選 ${picks[0]} 並送出`, `Send choice ${picks[0]}`);

  async function send(kind: 'send' | 'hold', confirmed = false) {
    if (busy) return;
    const reply = quickReplyText({
      text,
      hold: kind === 'hold',
      qs,
      picks,
      note,
      ...(asked.length ? { proxyName: me.name } : {}),
    });
    // 只附圖、沒打字也算送出想法
    const imageOnly = reply === null && kind === 'send' && qs.length === 1 && !picks[0] && hasFiles;
    if (reply === null && !imageOnly) return;
    if (asked.length && !confirmed) return setAsking(kind);
    setAsking(null);
    setBusy(true);
    setError('');
    try {
      const sameGrants = kind === 'send' && !textOnly && !asked.length ? grants : [];
      const delayed = undoReply && kind === 'send' && !grantAsks(text).length;
      let answered = await alreadyAnswered(message, me.id, sameGrants);
      if (!answered && delayed) {
        if (!(await undo.wait())) return;
        answered = await alreadyAnswered(message, me.id, sameGrants);
      }
      if (answered) {
        toast(t('這則你已經回覆過了，沒有再發一次'));
        setPicks([]);
        onSent?.();
        return;
      }
      const project = message.project || 'all';
      const fileIds = await uploadAttachments(key, project);
      const sent = await api<{ flowNote?: FlowNote }>('/api/messages', {
        method: 'POST',
        body: {
          text: reply ?? `[回覆] ${asked.length ? proxyTag(false, me.name) + '：' : ''}`,
          requestId: (requestId.current ??= newRequestId()),
          replyToMessageId: message.messageId,
          ...(message.author?.participantId ? { recipientIds: [message.author.participantId] } : {}),
          project,
          ...(fileIds ? { fileIds } : {}),
        },
      });
      requestId.current = null;
      onFlowNote?.(sent.flowNote);
      setNote('');
      setPicks([]);
      inlineAttachments.clear?.(key);
      live?.pullSoon();
      toast(t('已送出'));
      onSent?.();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const blocked = busy || !!asking;
  const stale = !!voidedBatch(message.approvals);
  const showEditor = !undoReply || writing || filled || (!qs.length && !grants.length);
  if (undo.pending) return <ReplyUndo cancel={undo.cancel} />;
  return (
    <div className="auth-row quick" data-q-root={message.messageId}>
      {qs.map((q, i) => (
        <div className="q-group" role="radiogroup" aria-label={t('選項')} key={q.no + '-' + i}>
          {(qs.length > 1 || q.named) && (
            <div className="q-title">
              {L(`問題${q.no}`, `Question ${q.no}`)}
              {q.title ? '　' + q.title : ''}
              {missing < qs.length && !picks[i] && <span className="pill-tag yellow">{t('未選')}</span>}
            </div>
          )}
          <div className={`q-opts${q.opts.some(o => o.label.length > 16) ? ' vertical' : ''}`}>
            {q.opts.map(o => {
              const rec = recs[i] === o.key;
              return (
                <button
                  type="button"
                  key={o.key}
                  className={`btn q-opt${rec ? ' rec' : ''}`}
                  role="radio"
                  aria-checked={picks[i] === o.key}
                  data-q-opt={o.key}
                  data-qm={message.messageId}
                  onClick={() => {
                    const next = [...picks];
                    next[i] = next[i] === o.key ? undefined : o.key;
                    setPicks(next);
                  }}
                >
                  <b>{o.key}</b>
                  <span>{rec ? o.label.replace(REC_MARK, '') : o.label}</span>
                  {rec && <span className="rec-tag">{L('建議', 'Recommended')}</span>}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {showEditor && (
        <div className="att-box">
          {inlineAttachments.renderGrid?.(key)}
          <textarea
            className="inl-text"
            rows={2}
            maxLength={1500}
            data-att-key={key}
            data-q-text={message.messageId}
            placeholder={t('想說什麼都可以寫在這裡')}
            aria-label={t('輸入想法')}
            value={note}
            onChange={e => setNote(e.target.value)}
            onPaste={e => pasteInto(key, e)}
            onKeyDown={e => {
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              if (!missing || textOnly || !qs.length) void send('send');
            }}
          />
          <div className="att-bar">
            {inlineAttachments.renderPickButton?.(key)}
            <AttachmentHint desk={t('Enter 送出 · Shift+Enter 換行 · 可直接貼上截圖')} />
          </div>
        </div>
      )}
      <div className="inl-actions">
        {!showEditor && (
          <button type="button" className="btn small" onClick={() => setWriting(true)}>
            {L('寫回覆', 'Write a reply')}
          </button>
        )}
        <button type="button" className="btn small" disabled={blocked} onClick={() => void send('hold')}>
          {t('暫緩處理')}
        </button>
        <button
          type="button"
          className="btn small primary"
          data-q-send={message.messageId}
          disabled={blocked || (!!missing && !textOnly) || stale}
          onClick={() => void send('send')}
        >
          {busy ? t('送出中…') : sendLabel}
        </button>
      </div>
      {!!grants.length && (
        <div className="muted small grant-note">
          <span>{L('按下會送出：', 'Will send: ')}</span>
          {grants.map(g => (
            <div key={g.act + g.sha + g.repo} className="grant-line" data-nt>
              {grantHead(g)}
              <code>{g.sha}</code>
              {g.repo ? `（${g.repo}）` : ''}
            </div>
          ))}
        </div>
      )}
      {asking && (
        <div
          className="auth-confirm"
          role="group"
          aria-label={
            asking === 'hold' ? L('確認暫緩', 'Confirm hold') : L('確認代答', 'Confirm answering for them')
          }
        >
          <b>
            {asking === 'hold'
              ? L(
                  `這題是問 ${askedNames} 的，確定要幫忙暫緩嗎？`,
                  `This question is for ${askedNames}. Put it on hold on their behalf?`,
                )
              : L(
                  `這題是問 ${askedNames} 的，確定要代答嗎？`,
                  `This question is for ${askedNames}. Answer on their behalf?`,
                )}
          </b>
          <span className="muted small">
            {L(
              `送出的回覆會標「${proxyTag(asking === 'hold', me.name)}」，讓 AI 知道不是本人回的。`,
              `The reply is tagged "${proxyTag(asking === 'hold', me.name)}" so the AI knows it did not come from the person asked.`,
            )}
          </span>
          <div className="row">
            <button type="button" className="btn primary" onClick={() => void send(asking, true)}>
              {asking === 'hold' ? L('確定暫緩', 'Put on hold') : L('確定代答', 'Answer for them')}
            </button>
            <button type="button" className="btn" onClick={() => setAsking(null)}>
              {t('取消')}
            </button>
          </div>
        </div>
      )}
      <ApprovalsNote approvals={message.approvals} />
      <TypedHint approvals={message.approvals} />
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
