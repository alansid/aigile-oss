// [需確認] 底下的授權列：誰看得到、commit／push 按鈕與確認框、快速回覆
import { useState } from 'react';
import { api } from '../api/api';
import type { Participant } from '../api/types';
import { L, t } from '../i18n';
import { useLive } from '../live';
import { toast } from '../ui/toast';
import { Answered, FlowNotes } from './answered';
import { useFlowNoteOf } from './flow-note-store';
import { fileNote, grantAsks, parseGitAuth, parseMessageTag } from './logic';
import { QuickReply, type DecisionCardRef } from './quick-reply';
import { ChangeLink } from '../ui/change-link';
import { cardKeyIn, ReviewBox, sendBackText, useReviewCommit } from './review-commit';
import { answerState } from './status';
import type { AuthAuthor, AuthMe, AuthMessage, FlowNote } from './types';

function newRequestId() {
  return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

const SHORT_SHA = /\b(?=[0-9a-f]*\d)[0-9a-f]{7,39}\b/;

// 回覆裡的授權原文，比對用，不翻譯
const PUSH_REPLY = /同意 push/;

interface Props {
  message: AuthMessage;
  me: AuthMe;
  author: AuthAuthor;
  people: Participant[];
  /** 收件匣：不必是收件人，處理過的也照樣出 */
  inbox?: boolean;
  onSent?: () => void;
  /** 回這則的訊息（顯示「已回覆」用） */
  replies?: AuthMessage[];
  /** 這則在講一張等我決定的決策卡 */
  decisionCard?: DecisionCardRef;
  onOpenCard?: (cardId: string, stepId?: string) => void;
  /** 請示 commit 的列附「看程式變更」 */
  onReviewChanges?: (cardId: string) => void;
}

const ownAi = (me: AuthMe, author: AuthAuthor) =>
  me.type === 'human' && author.memberType === 'ai' && author.ownerParticipantId === me.id;

/** 自己 AI 發的，或別人發給我（收件匣不限收件人）的 [需確認] 才出按鈕 */
export function canAnswerHere(message: AuthMessage, me: AuthMe, author: AuthAuthor, inbox = false) {
  if (parseMessageTag(message.text) !== '需確認' || (message.resolution && !inbox)) return false;
  const fromOther = message.author?.participantId !== me.id;
  const toMe = (message.recipients ?? []).some(r => r.participantId === me.id);
  return ownAi(me, author) || (me.type === 'human' && fromOther && (inbox || toMe));
}

/** 請 push 卻抓不到可授權的版本時，說明原因 */
function PushHint({ text, commitAsk }: { text: string; commitAsk: boolean }) {
  if (commitAsk)
    return (
      <div className="auth-row hint">
        {t(
          '同時提到 commit 與 push：只會將「要 push 的 SHA：40 碼 SHA」視為推送目標（不會誤拿基底 SHA）。要一併授權 push 請補寫該欄，或先同意 commit。',
        )}
      </div>
    );
  return SHORT_SHA.test(text) ? (
    <div className="auth-row hint">
      {t('訊息沒有完整 40 碼 SHA，無法一鍵授權 push。請要求 AI 補上，或手動回覆。')}
    </div>
  ) : null;
}

export function AuthBox(props: Props) {
  const {
    message,
    me,
    author,
    people,
    inbox,
    onSent,
    replies = [],
    decisionCard,
    onOpenCard,
    onReviewChanges,
  } = props;
  const live = useLive();
  const [localNote, setFlowNote] = useState<FlowNote>();
  const storedNote = useFlowNoteOf(message.messageId); // 在訊息頁底下的「回覆」框回的，也算在這則上
  const flowNote = localNote ?? storedNote;
  const [reopen, setReopen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [authPending, setAuthPending] = useState<{ kind: 'commit' | 'push'; sha?: string } | null>(null);
  const [authError, setAuthError] = useState('');
  // 附檔訊息只看 [文件] 之前的說明，檔名不會誤觸授權列
  const effectiveMessage = message.file ? { ...message, text: fileNote(message.text) } : message;
  const text = effectiveMessage.text ?? '';
  const gitAuth =
    ownAi(me, author) && author.roleKey === 'PG' && !grantAsks(text).length
      ? parseGitAuth(text)
      : { commitAsk: false, pushAsk: false, shas: [] as string[] };
  const review = useReviewCommit(
    message,
    canAnswerHere(message, me, author, inbox) &&
      (gitAuth.commitAsk || (ownAi(me, author) && grantAsks(text).some(g => g.act === 'commit'))),
  );
  // 標過「已處理」的請示：訊息頁收起來，按了才展開
  if (message.resolution && !inbox && !reopen) {
    const asked = canAnswerHere({ ...message, resolution: undefined }, me, author, inbox);
    return asked ? (
      <button
        type="button"
        className="link small ans-reopen"
        data-ans-reopen={message.messageId}
        onClick={() => setReopen(true)}
      >
        {t('還是要回答')}
      </button>
    ) : null;
  }
  const open = reopen ? { ...message, resolution: undefined } : message;
  if (!canAnswerHere(open, me, author, inbox)) return null;
  const state = answerState(message, replies, me.id, people, gitAuth);
  const mine = replies.filter(r => r.author?.participantId === me.id);

  function buildGitAuthText(pending: { kind: 'commit' | 'push'; sha?: string }): string {
    if (pending.kind === 'push') return `[回覆] 同意 push：${pending.sha ?? ''}`;
    return `[回覆] 同意 commit（針對第 ${message.sequence ?? ''} 則），請附完整 40 碼 SHA`;
  }

  async function sendGitAuth() {
    if (!authPending) return;
    const authText = buildGitAuthText(authPending);
    setBusy(true);
    setAuthError('');
    try {
      const sent = await api<{ flowNote?: FlowNote }>('/api/messages', {
        method: 'POST',
        body: {
          text: authText,
          requestId: newRequestId(),
          replyToMessageId: message.messageId,
          ...(message.author?.participantId ? { recipientIds: [message.author.participantId] } : {}),
          project: message.project || 'all',
        },
      });
      setAuthPending(null);
      setFlowNote(sent.flowNote);
      live?.pullSoon();
      toast(L('已送出授權', 'Authorization sent'));
      onSent?.();
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function sendBack() {
    if (!review?.mismatch) return;
    setBusy(true);
    try {
      await api('/api/messages', {
        method: 'POST',
        body: {
          project: message.project || 'all',
          replyToMessageId: message.messageId,
          replyFrom: message.author ? [message.author.participantId] : [],
          text: sendBackText(review.mismatch),
          requestId: `rvback:${message.messageId}`,
        },
      });
      toast(t('已退回，請它重新送審'));
      live?.pullSoon();
      onSent?.();
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-box">
      {state.sent && (
        <>
          <Answered message={effectiveMessage} reply={state.sent} />
          <FlowNotes note={flowNote} onOpenCard={onOpenCard} />
        </>
      )}
      {!state.sent && <FlowNotes note={flowNote} onOpenCard={onOpenCard} />}
      {(state.retry || (!state.answered && !gitAuth.commitAsk && !gitAuth.pushAsk)) && (
        <>
          {review && !gitAuth.commitAsk && <ReviewBox info={review} />}
          <QuickReply
            message={effectiveMessage}
            me={me}
            people={people}
            decisionCard={decisionCard}
            onOpenCard={onOpenCard}
            onFlowNote={setFlowNote}
            onSent={onSent}
            undoReply={inbox}
          />
        </>
      )}
      {(gitAuth.commitAsk || gitAuth.pushAsk) && (
        <div className="auth-pair row wrap" style={{ marginTop: 6 }}>
          {gitAuth.commitAsk && !state.answered && review && <ReviewBox info={review} />}
          {gitAuth.commitAsk && !state.answered && review?.mismatch && (
            <button
              type="button"
              className="btn auth-btn"
              data-rv-back={message.messageId}
              disabled={busy}
              onClick={() => void sendBack()}
            >
              {t('退回重新送審')}
            </button>
          )}
          {gitAuth.commitAsk && !state.answered && (
            <button
              type="button"
              className={`btn small ${review?.mismatch ? 'plain' : 'primary'}`}
              data-auth="commit"
              data-amsg={message.messageId}
              disabled={busy}
              onClick={() => {
                setAuthError('');
                setAuthPending({ kind: 'commit' });
              }}
            >
              {review?.mismatch
                ? t('仍要同意')
                : L('同意 commit（只存在本機）', 'Approve commit (local only)')}
            </button>
          )}
          {gitAuth.commitAsk && !state.answered && onReviewChanges && cardKeyIn(text) && (
            <ChangeLink onClick={() => onReviewChanges(cardKeyIn(text)!)} />
          )}
          {gitAuth.shas.map(sha => {
            const done = mine.find(r => (r.text ?? '').includes('同意 push：' + sha));
            const label = `${sha.slice(0, 7)}…${sha.slice(-4)}`;
            return done ? (
              <div className="auth-row sent" key={sha}>
                <b>{L('已授權 Push', 'Push authorized')}</b>
                <span className="muted small">{L(`僅限 ${label}`, `Only ${label}`)}</span>
              </div>
            ) : (
              <button
                key={sha}
                type="button"
                className="btn small primary"
                data-auth="push"
                data-asha={sha}
                data-amsg={message.messageId}
                disabled={busy}
                onClick={() => {
                  setAuthError('');
                  setAuthPending({ kind: 'push', sha });
                }}
              >
                {L(
                  `⬆ 同意 push（推上 GitHub）${sha.slice(0, 7)}…${sha.slice(-4)}`,
                  `⬆ Approve push (to GitHub) ${sha.slice(0, 7)}…${sha.slice(-4)}`,
                )}
              </button>
            );
          })}
        </div>
      )}
      {gitAuth.pushAsk && !gitAuth.shas.length && !mine.some(r => PUSH_REPLY.test(r.text ?? '')) && (
        <PushHint text={text} commitAsk={gitAuth.commitAsk} />
      )}
      {authPending && (
        <div className="auth-confirm" role="group" aria-label={L('確認送出', 'Confirm send')}>
          <b>{L('你將以自己的名義送出：', 'You will send as yourself:')}</b>
          <div className="auth-text">
            {buildGitAuthText(authPending)}
            <span className="muted small">
              {L(
                `回覆 ${author.name} 那則；收件人 ${author.name}`,
                `Reply to ${author.name}; recipient ${author.name}`,
              )}
            </span>
          </div>
          {authPending.kind === 'push' ? (
            <span className="muted small">
              {L(
                '授權只綁這個 SHA 與這一次；下次 push 需重新授權。',
                'Authorization is bound to this SHA for this push only.',
              )}
            </span>
          ) : (
            <span className="muted small">
              {L(
                '只授權建本機 commit，不會自動推上遠端。這則沒有寫「請同意 commit：版本」，卡片流程的「提交」不會算同意。',
                'Only authorizes a local commit; will not push. Card flow commit step is not counted.',
              )}
            </span>
          )}
          {authError && (
            <p className="error" role="alert">
              {L(`送出失敗：${authError} 可按「重試」。`, `Send failed: ${authError}. Click Retry.`)}
            </p>
          )}
          <div className="row">
            <button
              type="button"
              className="btn small primary"
              data-auth-send={message.messageId}
              disabled={busy}
              onClick={() => void sendGitAuth()}
            >
              {authError ? L('重試', 'Retry') : L('確認送出', 'Confirm')}
            </button>
            <button
              type="button"
              className="btn small"
              data-auth-cancel={message.messageId}
              disabled={busy}
              onClick={() => {
                setAuthError('');
                setAuthPending(null);
              }}
            >
              {t('取消')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
