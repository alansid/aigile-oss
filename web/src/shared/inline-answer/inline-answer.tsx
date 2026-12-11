// 行內回答共用元件：待你處理清單與卡片抽屜共用，類名照舊版 style.css
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { addFiles, AttachmentHint, pasteInto, useAttachments, useFileDrop } from '../attachments';
import { CardPicker } from '../card-pick';
import { L, t } from '../i18n';
import { ReplyUndo, useUndoableReply } from '../ui/undo-reply';
import {
  clearInlineDraft,
  removeInlineRecipient,
  useInlineDraft,
  useOpenMobileInline,
  useRemovedRecipients,
} from './drafts';
import {
  computeCardRecipients,
  decisionOptionsOf,
  isInlineFilled,
  recommendedOptionIndex,
  shouldEnterSend,
} from './logic';
import type { InlineAnswerAction, InlineAnswerProps, InlineSubmitPayload } from './types';

function newRequestId(): string {
  return `req_web_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function useNarrowViewport(): boolean {
  const [narrow, setNarrow] = useState(() =>
    typeof matchMedia === 'function' ? matchMedia('(max-width: 600px)').matches : false,
  );
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia('(max-width: 600px)');
    const onChange = () => setNarrow(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return narrow;
}

export function InlineAnswer({
  itemKey,
  kind,
  undoReply,
  meId,
  card,
  members = [],
  emphasizeSend = true,
  attachments,
  onAtClick,
  onSubmit,
  beforeSubmit,
}: InlineAnswerProps) {
  const [draft, setDraft] = useInlineDraft(itemKey);
  const undo = useUndoableReply();
  const removedIds = useRemovedRecipients(itemKey);
  const [openMobile, setOpenMobile] = useOpenMobileInline();
  const narrow = useNarrowViewport();
  const [busyState, setBusyState] = useState<{ action: InlineAnswerAction; result?: string } | null>(null);
  const [error, setError] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const requestIdRef = useRef<string | null>(null);

  // 訂閱附件格：只貼圖沒打字，送出鈕也要跟著亮
  const hasAtt = useAttachments(itemKey).items.length > 0 && !!attachments;
  const busy = busyState !== null;
  const attDrop = useFileDrop(files => addFiles(itemKey, files), { disabled: busy });
  const isBusy = (action: InlineAnswerAction, result?: string) =>
    busyState?.action === action && (result === undefined || busyState.result === result);
  const canNeed1 = isInlineFilled(draft, 1, hasAtt);
  const canNeed2 = isInlineFilled(draft, 2, hasAtt);

  const recipients = useMemo(
    () => (kind === 'card' ? computeCardRecipients({ card, draft, members, meId, removedIds }) : []),
    [kind, card, draft, members, meId, removedIds],
  );

  const options = useMemo(() => (kind === 'decision' ? decisionOptionsOf(card) : []), [kind, card]);
  const recIdx = useMemo(
    () => (kind === 'decision' ? recommendedOptionIndex(card?.decision?.recommendation, options) : -1),
    [kind, card?.decision?.recommendation, options],
  );

  async function runAction(action: InlineAnswerAction, result?: string) {
    if (busy) return;
    const text = draft.trim();
    if (action === 'decide' && (result === '不同意' || result === '要求補充') && !text) {
      setError(t('請先寫說明'));
      return;
    }

    const requestId = (requestIdRef.current ??= newRequestId());
    const payload: InlineSubmitPayload = {
      itemKey,
      kind,
      action,
      text,
      ...(result ? { result } : {}),
      recipients,
      requestId,
    };

    const guardMsg = beforeSubmit?.(payload);
    if (guardMsg) {
      setError(guardMsg);
      return;
    }

    setError('');
    setBusyState({ action, result });
    try {
      if (undoReply && action === 'send' && !(await undo.wait())) return;
      await onSubmit(payload);
      requestIdRef.current = null;
      clearInlineDraft(itemKey);
      attachments?.clear?.(itemKey);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(`${t('送出失敗：')}${msg}${t('（內容還在，可以再試一次）')}`);
    } finally {
      setBusyState(null);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    const enterSends = kind !== 'sugg';
    const isDesktop = !narrow;
    if (
      !shouldEnterSend({
        key: e.key,
        isComposing: e.nativeEvent.isComposing,
        keyCode: e.keyCode,
        defaultPrevented: e.defaultPrevented,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        shiftKey: e.shiftKey,
        altKey: e.altKey,
        enterSends,
        isDesktop,
      })
    ) {
      return;
    }
    e.preventDefault();
    if (kind === 'sugg' && canNeed2) void runAction('sugg-note');
    else if (kind === 'decision' && canNeed1) void runAction('opinion');
    else if ((kind === 'confirm' || kind === 'card') && canNeed1) void runAction('send');
  }

  function handleAtButton() {
    const ta = textareaRef.current;
    if (ta) {
      const pos = ta.selectionStart ?? draft.length;
      const pre = draft.slice(0, pos);
      const sep = pre && !/\s$/.test(pre) ? ' ' : '';
      const next = pre + sep + '@' + draft.slice(pos);
      setDraft(next);
      const cursor = pos + sep.length + 1;
      requestAnimationFrame(() => {
        ta.focus();
        ta.setSelectionRange(cursor, cursor);
      });
    }
    onAtClick?.(ta);
  }

  if (undo.pending) return <ReplyUndo cancel={undo.cancel} />;

  // 手機窄版收合：非決策只顯示展開按鈕；決策保留選項按鈕＋「其他回覆…」
  if (narrow && openMobile !== itemKey) {
    if (kind !== 'decision') {
      return (
        <button
          type="button"
          className="btn small inl-open"
          data-inl-open={itemKey}
          data-testid={`inl-open-${itemKey}`}
          onClick={() => setOpenMobile(itemKey)}
        >
          {t('決定或回覆…')}
        </button>
      );
    }
    return (
      <div className="inl" data-inl-root={itemKey} data-testid={`inl-${itemKey}`}>
        <div className="inl-actions">
          {options.map((opt, i) => (
            <button
              key={opt}
              type="button"
              className={`btn small${i === recIdx ? ' primary rec' : ''}`}
              disabled={busy}
              data-inl={itemKey}
              data-inl-act="decide"
              data-result={opt}
              onClick={() => void runAction('decide', opt)}
            >
              {isBusy('decide', opt) ? (
                t('送出中…')
              ) : (
                <>
                  {t('決定「{0}」', { 0: opt })}
                  {i === recIdx && <span className="rec-tag">{L('建議', 'Recommended')}</span>}
                </>
              )}
            </button>
          ))}
          <button
            type="button"
            className="btn small inl-open"
            data-inl-open={itemKey}
            onClick={() => setOpenMobile(itemKey)}
          >
            {t('其他回覆…')}
          </button>
        </div>
        <p className="error small" role="alert">
          {error}
        </p>
      </div>
    );
  }

  // 建議類型（無附件格）
  if (kind === 'sugg') {
    return (
      <div className="inl" data-inl-root={itemKey} data-testid={`inl-${itemKey}`}>
        <div className="inl-field">
          <textarea
            ref={textareaRef}
            autoComplete="off"
            autoCorrect="on"
            className="inl-text"
            rows={2}
            maxLength={1500}
            value={draft}
            disabled={busy}
            data-inl-text={itemKey}
            data-testid={`inl-text-${itemKey}`}
            placeholder={t('想說明或留言給提案的 AI（Ctrl+Enter 留言）')}
            aria-label={t('輸入想法')}
            onChange={e => setDraft(e.target.value)}
            onPaste={e => pasteInto(itemKey, e)}
            onKeyDown={onKeyDown}
          />
        </div>
        <div className="inl-actions">
          <span className="inl-why">{L('灰色按鈕要先寫說明', 'Write a note first')}</span>
          <button
            type="button"
            className="btn small"
            disabled={busy || !canNeed2}
            data-testid={`inl-sugg-note-${itemKey}`}
            onClick={() => void runAction('sugg-note')}
          >
            {isBusy('sugg-note') ? t('送出中…') : t('只留言')}
          </button>
          <button
            type="button"
            className="btn small"
            disabled={busy || !canNeed2}
            data-testid={`inl-sugg-skip-${itemKey}`}
            onClick={() => void runAction('sugg-skip')}
          >
            {isBusy('sugg-skip') ? t('送出中…') : t('略過並附原因')}
          </button>
        </div>
        <p className="error small" role="alert">
          {error}
        </p>
      </div>
    );
  }

  const placeholder =
    kind === 'card'
      ? t('想說什麼都可以寫在這裡，打 @ 可以指定人')
      : kind === 'decision'
        ? t('說明可選填；不同意或要求補充一定要寫；先放著可寫原因')
        : t('想說什麼都可以寫在這裡');

  const hint =
    kind === 'decision'
      ? t('Enter 只留言 · Shift+Enter 換行 · 可直接貼上截圖')
      : t('Enter 送出 · Shift+Enter 換行 · 可直接貼上截圖');

  const sendLabel =
    kind === 'card'
      ? recipients.length
        ? t('送出並通知 {n} 人', { n: recipients.length })
        : t('送出（不通知人）')
      : t('送出');

  const ownerIsMe = card?.owner?.participantId === meId;

  return (
    <div className="inl" data-inl-root={itemKey} data-testid={`inl-${itemKey}`}>
      <div className={`att-box ${attDrop.dropClass}`} {...attDrop.dropProps}>
        {attachments?.renderGrid?.(itemKey)}
        <div className="inl-field">
          <textarea
            ref={textareaRef}
            autoComplete="off"
            autoCorrect="on"
            className="inl-text"
            rows={2}
            maxLength={1500}
            value={draft}
            disabled={busy}
            data-inl-text={itemKey}
            data-testid={`inl-text-${itemKey}`}
            placeholder={placeholder}
            aria-label={t('輸入想法')}
            onChange={e => setDraft(e.target.value)}
            onPaste={e => pasteInto(itemKey, e)}
            onKeyDown={onKeyDown}
          />
          {kind === 'card' && card && <CardPicker project={card.project} selfId={card.cardId} />}
        </div>
        <div className="att-bar">
          {attachments?.renderPickButton?.(itemKey)}
          {kind === 'card' && (
            <button
              type="button"
              className="btn att-pick att-at"
              data-inl-at={itemKey}
              disabled={busy}
              aria-label={t('＠ 加人')}
              title={t('＠ 加人')}
              onClick={handleAtButton}
            >
              @
            </button>
          )}
          <AttachmentHint desk={hint} />
          {(kind === 'confirm' || kind === 'card') && (
            <button
              type="button"
              className={`btn small${kind === 'confirm' || emphasizeSend ? ' primary' : ''}`}
              disabled={busy || !canNeed1}
              data-inl={itemKey}
              data-inl-act="send"
              data-testid={`inl-send-${itemKey}`}
              onClick={() => void runAction('send')}
            >
              {isBusy('send') ? t('送出中…') : sendLabel}
            </button>
          )}
        </div>
      </div>

      {kind === 'card' && (
        <div className="inl-to" data-testid={`inl-to-${itemKey}`}>
          <span className="muted small">{t('會通知：')}</span>
          {recipients.length ? (
            recipients.map(r => (
              <span key={r.id} className="to-chip">
                <b>{r.name}</b>
                <span className="muted small">{t(r.why)}</span>
                <button
                  type="button"
                  className="to-x"
                  disabled={busy}
                  aria-label={t('不通知 {name}', { name: r.name })}
                  onClick={() => removeInlineRecipient(itemKey, r.id)}
                >
                  ×
                </button>
              </span>
            ))
          ) : (
            <span className="muted small">
              {t('沒有人（')}
              {ownerIsMe ? t('你是負責人') : card?.owner ? t('負責人已移除') : t('沒有負責人')}
              {t('，')}
              {card?.waitFor ? t('等誰已移除') : t('也沒有等誰')}
              {t('）')}
            </span>
          )}
        </div>
      )}

      {kind === 'decision' && (
        <>
          <div className="inl-actions">
            <span className="inl-why">{L('灰色按鈕要先寫說明', 'Write a note first')}</span>
            <button
              type="button"
              className="btn small"
              data-inl-act="defer"
              disabled={busy}
              data-testid={`inl-defer-${itemKey}`}
              onClick={() => void runAction('defer')}
            >
              {isBusy('defer') ? t('送出中…') : t('先放著')}
            </button>
            <button
              type="button"
              className="btn small"
              data-need="1"
              disabled={busy || !canNeed1}
              data-testid={`inl-opinion-${itemKey}`}
              onClick={() => void runAction('opinion')}
            >
              {isBusy('opinion') ? t('送出中…') : t('只留言，不決定')}
            </button>
            <button
              type="button"
              className="btn small"
              disabled={busy || !canNeed2}
              data-testid={`inl-disagree-${itemKey}`}
              onClick={() => void runAction('decide', '不同意')}
            >
              {isBusy('decide', '不同意') ? t('送出中…') : t('不同意')}
            </button>
            <button
              type="button"
              className="btn small"
              disabled={busy || !canNeed2}
              data-testid={`inl-more-${itemKey}`}
              onClick={() => void runAction('decide', '要求補充')}
            >
              {isBusy('decide', '要求補充') ? t('送出中…') : t('要求補充')}
            </button>
          </div>
          <div className="inl-actions inl-opts">
            {options.map((opt, i) => (
              <button
                key={opt}
                type="button"
                className={`btn small${i === recIdx ? ' primary rec' : ''}`}
                disabled={busy}
                data-inl={itemKey}
                data-inl-act="decide"
                data-result={opt}
                data-testid={`inl-opt-${itemKey}-${i}`}
                onClick={() => void runAction('decide', opt)}
              >
                {isBusy('decide', opt) ? (
                  t('送出中…')
                ) : (
                  <>
                    {t('決定「{0}」', { 0: opt })}
                    {i === recIdx && <span className="rec-tag">{L('建議', 'Recommended')}</span>}
                  </>
                )}
              </button>
            ))}
          </div>
          <p className="muted small inl-note">
            {t('留言會通知提案人；先放著會移出「要你處理」，之後可在工作頁恢復。')}
          </p>
        </>
      )}

      <p className="error small" role="alert">
        {error}
      </p>
    </div>
  );
}
