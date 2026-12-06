import { useEffect, useState } from 'react';
import { CardText } from './card-text';
import { api } from '../../../shared/api/api';
import type { Participant } from '../../../shared/api/types';
import { L, t, personName } from '../../../shared/i18n';
import { useLive } from '../../../shared/live';
import { Avatar } from '../../../shared/ui/avatar';
import { confirmDialog } from '../../../shared/ui/confirm';
import { toast } from '../../../shared/ui/toast';
import { AuthBox } from '../../../shared/auth-reply';
import { aiParts, extractCardIds } from '../logic';
import { useProjects } from '../../../shared/api/queries';
import { useCardsCache } from '../../../shared/cards';
import {
  displayMessageTag,
  firstSentence,
  hasOptionButtons,
  localizedTag,
  messageTagTone,
  stripCardKey,
  stripOptions,
  tOnly,
} from '../view-helpers';
import type { MsgItem } from '../types';
import { cardKeyIn } from '../../../shared/auth-reply/review-commit';
import { ChangeLink } from '../../../shared/ui/change-link';
import { store, TOKEN_KEY, workspaceHeaders } from '../../../shared/auth/store';

/** 專案文件要帶登入才下載得到：取 blob 顯示；失敗時顯示檔名，不顯示破圖 */
function authFetch(url: string) {
  const token = store.get(TOKEN_KEY);
  return fetch(url, {
    headers: { ...workspaceHeaders(), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
}

function DocImage({ src, name, className }: { src?: string; name: string; className?: string }) {
  const [state, setState] = useState<{ src?: string; url: string; failed: boolean }>({
    src,
    url: '',
    failed: !src,
  });
  if (state.src !== src) setState({ src, url: '', failed: !src });
  useEffect(() => {
    if (!src) return;
    let active = true;
    let created = '';
    authFetch(src)
      .then(res => (res.ok ? res.blob() : null))
      .then(blob => {
        if (!active) return;
        if (!blob) {
          setState(s => ({ ...s, failed: true }));
          return;
        }
        created = URL.createObjectURL(blob);
        setState(s => ({ ...s, url: created }));
      })
      .catch(() => {
        if (active) setState(s => ({ ...s, failed: true }));
      });
    return () => {
      active = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [src]);
  if (state.failed) return <span className="doc-img-name">{name}</span>;
  if (!state.url) return <span className="doc-img-loading" aria-hidden="true" />;
  return <img className={className} alt={name} src={state.url} />;
}

async function downloadDoc(url: string | undefined, name: string) {
  if (!url) return;
  try {
    const res = await authFetch(url);
    if (!res.ok) throw new Error(String(res.status));
    const blobUrl = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  } catch {
    toast(L('下載失敗', 'Download failed'));
  }
}

// AI 發的送審原文，比對用，不翻譯
const REVIEW_MSG = /請你審查|審查：通過/; /* i18n-ok：比對訊息原文 */

import { RecoveryButton } from './recovery-button';

/** 名字旁的身分（舊版 roleChip）：AI 標 AI，人標這個專案的角色 */
function RoleChip({ person, project }: { person: object; project?: string | null }) {
  const p = person as { memberType?: string; role?: string; projectRoles?: Record<string, string> };
  if (p.memberType === 'ai') return <span className="msg-role ai">AI</span>;
  // 有分專案角色的人只看這則訊息的專案（舊版 roleIn），沒設就不標
  const mine = p.projectRoles ? (project ? p.projectRoles[project] : '') : p.role;
  const role = p.memberType === 'human' ? mine : '';
  return role ? <span className="msg-role">{role}</span> : null;
}

export function MsgItemRow({
  msg,
  meId,
  meType,
  people,
  onReply,
  onOpenCard,
  onNewCard,
  onMutated,
  replies,
  decisionCard,
  onReviewChanges,
  cardIdInGroup,
  parent,
  onJump,
  waiting,
  waitingMinutes,
  slimMode,
  onCollapse,
}: {
  msg: MsgItem;
  meId: string;
  meType: string;
  people: Participant[];
  onReply: (m: MsgItem) => void;
  onOpenCard: (cardId: string, stepId?: string) => void;
  onNewCard: (m: MsgItem) => void;
  onMutated: (updated: MsgItem) => void;
  replies: MsgItem[];
  decisionCard?: { cardId: string; version?: number; deferred?: boolean };
  onReviewChanges?: (cardId: string) => void;
  cardIdInGroup?: string;
  /** 被回覆的那一則（還沒載到就沒有） */
  parent?: MsgItem;
  onJump?: (messageId: string) => void;
  /** 指派後逾時還沒讀的 AI */
  waiting?: string[];
  waitingMinutes?: number;
  slimMode?: boolean;
  onCollapse?: () => void;
}) {
  const live = useLive();
  const knownCards = useCardsCache().data?.byId;
  const projectList = useProjects().data?.items;
  const [viewerIdx, setViewerIdx] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [textExpanded, setTextExpanded] = useState(false);

  async function deleteOrRestore(restore: boolean) {
    if (!restore) {
      const ok = await confirmDialog({
        title: L('刪除這則訊息？', 'Delete this message?'),
        message: L('刪除後群組會看到已刪除提示。', 'The conversation will show a deletion notice.'),
        danger: true,
        confirmText: t('刪除'),
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const res = await api<{ message: MsgItem }>(
        `/api/messages/${encodeURIComponent(msg.messageId)}${restore ? '/restore' : ''}`,
        { method: restore ? 'POST' : 'DELETE' },
      );
      onMutated(res.message);
      live?.pullSoon();
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const allDocs = msg.docs ?? [];
  const docImgs = allDocs.filter(
    d => d.available && ['png', 'jpg', 'jpeg'].includes((d.ext || '').toLowerCase()),
  );
  const docOthers = allDocs.filter(
    d => d.available && !['png', 'jpg', 'jpeg'].includes((d.ext || '').toLowerCase()),
  );
  const docGone = allDocs.length - docImgs.length - docOthers.length;

  useEffect(() => {
    if (viewerIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setViewerIdx(null);
      else if (e.key === 'ArrowRight' && docImgs.length > 1) {
        setViewerIdx(i => (i === null ? null : (i + 1) % docImgs.length));
      } else if (e.key === 'ArrowLeft' && docImgs.length > 1) {
        setViewerIdx(i => (i === null ? null : (i - 1 + docImgs.length) % docImgs.length));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewerIdx, docImgs.length]);

  if (msg.deletedAt) {
    return (
      <article className="msg" id={`msg-${msg.messageId}`}>
        <p className="muted">{L('這則訊息已刪除', 'This message was deleted')}</p>
        <div className="msg-foot">
          <div className="msg-foot-right">
            <RecoveryButton
              msg={msg}
              meType={meType}
              busy={busy}
              onRun={deleteOrRestore}
              onMutated={onMutated}
            />
          </div>
        </div>
      </article>
    );
  }

  const authorPerson = people.find(p => p.participantId === msg.author?.participantId) ?? {
    participantId: msg.author?.participantId ?? 'unknown',
    name: msg.author?.name ?? '?',
    memberType: msg.author?.memberType ?? 'human',
  };
  const tag = displayMessageTag(msg.text);
  // 不存在的卡號就是一般文字，不給按鈕（舊版 isCardRef）
  const cards = extractCardIds(msg.text).filter(
    id =>
      /^C-\d{3,}$/.test(id) || !!knownCards?.[id] || !!projectList?.some(p => p.code === id.split('-')[0]),
  );
  if (msg.cardId && !cards.includes(msg.cardId)) cards.unshift(msg.cardId);

  // 伺服器多檔時 file＝第一個、files＝全部：用 fileId 去重，不然第一個檔會出現兩次
  const allFiles = [...(msg.files ?? []), ...(msg.file ? [msg.file] : [])].filter(
    (f, i, all) => all.findIndex(x => x.fileId === f.fileId) === i,
  );
  const rawBody = cardIdInGroup ? stripCardKey(msg.text ?? '', cardIdInGroup) : (msg.text ?? '');
  // 名字旁已經有標籤，內文不重寫（舊版 textHtml／groupMsgHtml）
  const untagged = tag ? rawBody.replace(/^\s*\[[^\]\n]{1,40}\]\s*/, '') : rawBody;
  const displayBody = hasOptionButtons(msg) ? stripOptions(untagged) : untagged;

  const isMine = msg.author?.participantId === meId;
  // AI 的訊息收成結論＋細節（舊版 aiTextHtml）；需確認、受阻不收
  const isAi =
    (people.find(p => p.participantId === msg.author?.participantId)?.memberType ??
      msg.author?.memberType) === 'ai';
  const fullText = msg.text ?? '';
  const longText =
    !isAi && allFiles.length === 0 && (fullText.split('\n').length > 6 || fullText.length > 400);
  const parts = isAi && !msg.file && !msg.files?.length ? aiParts(displayBody) : null;
  const fold = !!parts?.rest && !/需確認|受阻/.test(tag);
  const replyFrom = msg.replyFrom ?? [];
  const needMe = !isMine && !msg.resolution && replyFrom.includes(meId);
  const myRecipient = (msg.recipients ?? []).find(recipient => recipient.participantId === meId);
  const fyiToMe = !isMine && !msg.resolution && myRecipient?.ask === false;
  const recipients = (msg.recipients ?? []).map(recipient =>
    recipient.participantId === meId
      ? L('你', 'you')
      : (people.find(person => person.participantId === recipient.participantId)?.name ?? recipient.name),
  );

  const cls = ['msg', cardIdInGroup ? 'gmsg' : '', isMine ? 'mine' : '', needMe ? 'need-me' : '']
    .filter(Boolean)
    .join(' ');

  return (
    <article
      className={cls}
      id={`msg-${msg.messageId}`}
      data-testid="msg-item"
      style={{ minWidth: 0, maxWidth: '100%' }}
    >
      <div className="msg-head">
        <Avatar of={authorPerson} />
        <div className="msg-who">
          <div className="msg-line1">
            <b className="msg-author">{personName(authorPerson.name)}</b>
            {!cardIdInGroup && <RoleChip person={authorPerson} project={msg.project} />}
            {tag && <span className={`pill-tag ${messageTagTone(tag)}`}>{localizedTag(tag)}</span>}
            {msg.audience === 'all' ? (
              <span className="to-h to-all">{L('全體', 'Everyone')}</span>
            ) : cardIdInGroup && needMe ? (
              <span className="apill ask me">{L('要你回覆', 'Reply needed')}</span>
            ) : !fyiToMe && !cardIdInGroup && recipients.length > 0 ? (
              <span className={needMe ? 'to-h to-you' : 'to-h'}>→ {recipients.join(L('、', ', '))}</span>
            ) : null}
            {msg.resolution && (
              <span
                className="tag resolved"
                title={L(
                  'AI 會當成暫緩，不再等、不重問',
                  'The AI treats this as on hold and will not keep waiting or ask again',
                )}
              >
                {(() => {
                  const byName = msg.resolution.by?.name || '';
                  const atStr = msg.resolution.at
                    ? new Date(msg.resolution.at).toLocaleTimeString(L('zh-TW', 'en-US'), {
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: false,
                      })
                    : '';
                  const suffix = [byName, atStr].filter(Boolean).join(' ');
                  return L(
                    `已處理（未回覆）${suffix ? ` · ${suffix}` : ''}`,
                    `Handled, no reply${suffix ? ` · ${suffix}` : ''}`,
                  );
                })()}
              </span>
            )}
            {!!waiting?.length && (
              <span
                className="tag unanswered"
                title={L(
                  `指派超過 ${waitingMinutes ?? 20} 分鐘仍未讀取`,
                  `Not read ${waitingMinutes ?? 20} minutes after assignment`,
                )}
              >
                {L(`尚未回應：${waiting.join('、')}`, `No reply yet: ${waiting.join(', ')}`)}
              </span>
            )}
            {fyiToMe && (
              <span className="apill fyi me" style={{ marginLeft: 'auto' }}>
                {L('知會你', 'FYI to you')}
              </span>
            )}
            {msg.createdAt && (
              <time
                className="msg-time muted small"
                dateTime={msg.createdAt}
                style={fyiToMe ? { marginLeft: 0 } : undefined}
              >
                {tOnly(msg.createdAt)}
              </time>
            )}
          </div>
        </div>
      </div>

      {msg.replyToMessageId && onJump && (
        <button
          type="button"
          className="quote"
          data-jump={msg.replyToMessageId}
          onClick={() => onJump(msg.replyToMessageId!)}
        >
          {parent ? (
            <>
              {L('回覆 ', 'Reply to ')}
              <b>{personName(parent.author?.name ?? '')}</b>
              {L('：', ': ')}
              {(parent.text ?? '').slice(0, 80)}
            </>
          ) : (
            L(
              `回覆 較早的訊息（${msg.replyToMessageId.slice(-6)}）`,
              `Reply to an earlier message (${msg.replyToMessageId.slice(-6)})`,
            )
          )}
        </button>
      )}

      <div
        className={`msg-body msg-text${longText && !textExpanded && !onCollapse ? ' clamp' : ''}`}
        style={{ whiteSpace: 'pre-wrap' }}
      >
        <CardText text={fold ? parts!.head : displayBody} onOpenCard={onOpenCard} />
        {fold && (
          <details className="msg-detail">
            <summary>{t('細節')}</summary>
            <div className="msg-rest">
              <CardText text={parts!.rest} onOpenCard={onOpenCard} />
            </div>
          </details>
        )}
      </div>

      {!cardIdInGroup && cards.length > 0 && (
        <div className="row wrap">
          {cards.map(cid => (
            <button key={cid} type="button" className="cid-chip" onClick={() => onOpenCard(cid)}>
              {cid}
            </button>
          ))}
        </div>
      )}

      {allFiles.length > 0 && (
        <div className="row wrap">
          {allFiles.map(f => (
            <a
              key={f.fileId}
              className="btn small"
              href={`/api/files/${encodeURIComponent(f.fileId)}`}
              download={f.name}
            >
              📎 {f.name}
            </a>
          ))}
        </div>
      )}

      {allDocs.length > 0 &&
        (!docImgs.length && !docOthers.length ? (
          <div className="file-card gone">
            {L('文件已從專案文件區刪除', 'Document deleted from project docs')}
          </div>
        ) : (
          <div className="msg-docs">
            {docImgs.length > 0 && (
              <div className={`fgrid fg-${docImgs.length} dgrid`}>
                {docImgs.map((d, i) => (
                  <button
                    key={d.docId || `${d.name}-${i}`}
                    type="button"
                    className="fg-cell"
                    data-dg-open={msg.messageId}
                    data-i={i}
                    aria-label={
                      docImgs.length > 1
                        ? L(`第 ${i + 1} 張，共 ${docImgs.length} 張：${d.name}，點開放大`, `${d.name}`)
                        : L(`${d.name}，點開放大`, d.name)
                    }
                    onClick={() => setViewerIdx(i)}
                  >
                    <DocImage src={d.downloadUrl} name={d.name} />
                  </button>
                ))}
              </div>
            )}
            {docOthers.length > 0 && (
              <div className="doc-refs">
                {docOthers.map((d, i) => (
                  <button
                    key={d.docId || `${d.name}-${i}`}
                    type="button"
                    className="btn small doc-ref"
                    onClick={() => void downloadDoc(d.downloadUrl, d.name)}
                  >
                    📄 <span className="doc-ref-name">{d.name}</span>
                  </button>
                ))}
              </div>
            )}
            {docGone > 0 && (
              <p className="fg-foot muted small">
                {L(`另有 ${docGone} 個文件已從專案文件區刪除`, `${docGone} more deleted from project docs`)}
              </p>
            )}
          </div>
        ))}

      {/* 送審與審查通過的訊息：附比較畫面入口（內文是 AI 發的原文） */}
      {onReviewChanges && REVIEW_MSG.test(msg.text ?? '') && cardKeyIn(msg.text ?? '') && (
        <ChangeLink onClick={() => onReviewChanges(cardKeyIn(msg.text ?? '')!)} />
      )}

      <AuthBox
        onReviewChanges={onReviewChanges}
        message={msg}
        me={{ id: meId, type: meType, name: people.find(p => p.participantId === meId)?.name ?? '' }}
        author={{ ...authorPerson, roleKey: authorPerson.roleKey || msg.author?.roleKey }}
        people={people}
        replies={replies}
        decisionCard={decisionCard}
        onOpenCard={onOpenCard}
      />

      {(onCollapse || longText || !(slimMode && authorPerson.memberType === 'human')) && (
        <div className="msg-foot">
          <div className="msg-foot-left">
            {longText && !onCollapse && (
              <button
                type="button"
                className="link more"
                aria-expanded={textExpanded}
                onClick={() => setTextExpanded(expanded => !expanded)}
              >
                {textExpanded ? L('收合', 'Collapse') : L('展開全文', 'Show full text')}
              </button>
            )}
            {onCollapse && (
              <button type="button" className="link more" data-fold={msg.messageId} onClick={onCollapse}>
                {L('收合 ▴', 'Collapse ▴')}
              </button>
            )}
            {!(slimMode && authorPerson.memberType === 'human') && (
              <>
                <button type="button" className="btn small reply-btn" onClick={() => onReply(msg)}>
                  <span className="msg-act-ico" aria-hidden="true">
                    ↩
                  </span>
                  {L('回覆', 'Reply')}
                </button>
                <button type="button" className="btn small reply-btn newcard" onClick={() => onNewCard(msg)}>
                  <span className="msg-act-ico" aria-hidden="true">
                    ⊞
                  </span>
                  {L('建卡', 'Card')}
                </button>
              </>
            )}
          </div>
          {!(slimMode && authorPerson.memberType === 'human') && (
            <div className="msg-foot-right">
              <RecoveryButton
                msg={msg}
                meType={meType}
                busy={busy}
                onRun={deleteOrRestore}
                onMutated={onMutated}
              />
            </div>
          )}
        </div>
      )}

      {viewerIdx !== null && docImgs[viewerIdx] && (
        <div className="viewer" role="dialog" aria-modal="true" onClick={() => setViewerIdx(null)}>
          <div className="vw-bar" onClick={e => e.stopPropagation()}>
            <span className="vw-title">
              {viewerIdx + 1} / {docImgs.length} · {docImgs[viewerIdx]!.name} · {authorPerson.name}
            </span>
            <button
              type="button"
              className="btn small"
              data-vw="dl"
              onClick={() => void downloadDoc(docImgs[viewerIdx]!.downloadUrl, docImgs[viewerIdx]!.name)}
            >
              ⬇ {L('下載', 'Download')}
            </button>
            <button type="button" className="btn small" onClick={() => setViewerIdx(null)}>
              ✕
            </button>
          </div>
          <div className="vw-stage" onClick={e => e.stopPropagation()}>
            <DocImage
              className="vw-img"
              src={docImgs[viewerIdx]!.downloadUrl}
              name={docImgs[viewerIdx]!.name}
            />
          </div>
        </div>
      )}
    </article>
  );
}

export function ThinMsgRow({
  msg,
  people,
  cardIdInGroup,
  onExpand,
}: {
  msg: MsgItem;
  people: Participant[];
  cardIdInGroup?: string;
  onExpand: () => void;
}) {
  const authorPerson = people.find(p => p.participantId === msg.author?.participantId) ?? {
    participantId: msg.author?.participantId ?? 'unknown',
    name: msg.author?.name ?? '?',
    memberType: msg.author?.memberType ?? 'human',
  };
  const tag = displayMessageTag(msg.text);
  const raw = cardIdInGroup ? stripCardKey(msg.text ?? '', cardIdInGroup) : (msg.text ?? '');
  const thinText = tag === 'AI 簽到' ? '' : firstSentence(raw);

  return (
    <article className="msg thin" id={`msg-${msg.messageId}`}>
      <button type="button" className="thin-btn" aria-expanded="false" onClick={onExpand}>
        <Avatar of={authorPerson} />
        <b className="msg-author nm-cut">{authorPerson.name}</b>
        {tag && <span className={`pill-tag ${messageTagTone(tag)}`}>{localizedTag(tag)}</span>}
        {thinText && <span className="thin-text">{thinText}</span>}
        {msg.createdAt && (
          <time className="msg-time" dateTime={msg.createdAt}>
            {tOnly(msg.createdAt)}
          </time>
        )}
      </button>
    </article>
  );
}

export function FlowLineRow({
  msg,
  people,
  onExpand,
}: {
  msg: MsgItem;
  people: Participant[];
  onExpand: () => void;
}) {
  const authorPerson = people.find(p => p.participantId === msg.author?.participantId) ?? {
    participantId: msg.author?.participantId ?? 'unknown',
    name: msg.author?.name ?? '?',
    memberType: msg.author?.memberType ?? 'human',
  };
  const tag = displayMessageTag(msg.text);
  const cid = msg.cardId || extractCardIds(msg.text)[0] || '';
  const desc = [tag ? localizedTag(tag) : '', cid].filter(Boolean).join(' ');
  return (
    <button
      type="button"
      className="flow-line"
      id={`msg-${msg.messageId}`}
      aria-expanded="false"
      onClick={onExpand}
    >
      <span className="fl-icon" aria-hidden="true">
        ⇢
      </span>
      <span className="fl-text">
        <b>{authorPerson.name}</b> {desc} ·{' '}
        {msg.createdAt && <time dateTime={msg.createdAt}>{tOnly(msg.createdAt)}</time>}
      </span>
    </button>
  );
}

export function SlimMsgRow({
  msg,
  meId,
  people,
  onExpand,
}: {
  msg: MsgItem;
  meId: string;
  people: Participant[];
  onExpand: () => void;
}) {
  const authorPerson = people.find(p => p.participantId === msg.author?.participantId) ?? {
    participantId: msg.author?.participantId ?? 'unknown',
    name: msg.author?.name ?? '?',
    memberType: msg.author?.memberType ?? 'human',
  };
  const tag = displayMessageTag(msg.text);
  const cid = msg.cardId || extractCardIds(msg.text)[0] || '';
  const needMe =
    msg.author?.participantId !== meId && !msg.resolution && (msg.replyFrom ?? []).includes(meId);
  return (
    <article
      className={needMe ? 'msg slim need-me' : 'msg slim'}
      id={`msg-${msg.messageId}`}
      style={{ minWidth: 0, maxWidth: '100%' }}
    >
      <button type="button" className="slim-btn" aria-expanded="false" onClick={onExpand}>
        <span className="slim-head">
          <span className="msg-author">{authorPerson.name}</span>
          {tag && <span className={`pill-tag ${messageTagTone(tag)}`}>{localizedTag(tag)}</span>}
          {cid && <span className="slim-card">{cid}</span>}
          {msg.createdAt && (
            <time className="msg-time" dateTime={msg.createdAt}>
              {tOnly(msg.createdAt)}
            </time>
          )}
        </span>
        <span className="slim-text">{firstSentence(msg.text ?? '')}</span>
      </button>
    </article>
  );
}
