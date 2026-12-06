// 卡片抽屜內的時間軸、交接資訊、關聯卡片與母子卡清單
import { Fragment, useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../../../shared/api/api';
import { L, t } from '../../../shared/i18n';
import { toast } from '../../../shared/ui/toast';
import type { CardDetail } from '../types';

const SHA40_SPLIT_RE = /\b([0-9a-f]{40})\b/g;

export function ShaChip({ sha }: { sha: string }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(sha);
      toast(L('已複製 SHA 全文', 'Full SHA copied'));
    } catch {
      toast(L('複製失敗', 'Copy failed'));
    }
  }
  return (
    <span className="sha">
      <code className="sha-short" title={sha}>
        {sha.slice(0, 7)}
      </code>
      <button type="button" className="link small" data-copy-sha={sha} onClick={() => void copy()}>
        {L('複製', 'Copy')}
      </button>
    </span>
  );
}

function TextWithShas({ text }: { text: string }) {
  const parts = text.split(SHA40_SPLIT_RE);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? <ShaChip key={`${part}-${i}`} sha={part} /> : <Fragment key={i}>{part}</Fragment>,
      )}
    </>
  );
}

function shortAt(iso: string | undefined): string {
  if (!iso) return '';
  return iso.slice(5, 16).replace('T', ' ');
}

export function CardHandoverBox({ card }: { card: CardDetail }) {
  const h = card.handover;
  if (!h) return null;
  return (
    <section className="dhandover" data-testid="card-handover">
      <div className="dhandover-head small">
        <b>{t('交接說明')}</b>
        <span className="muted">
          {h.from?.name || ''} → {h.to?.name || ''}
          {h.at ? ` · ${shortAt(h.at)}` : ''}
        </span>
      </div>
      <dl className="dfields compact">
        {h.progress && (
          <>
            <dt>{t('目前進度')}</dt>
            <dd>
              <TextWithShas text={h.progress} />
            </dd>
          </>
        )}
        {h.nextStep && (
          <>
            <dt>{t('下一步')}</dt>
            <dd>
              <TextWithShas text={h.nextStep} />
            </dd>
          </>
        )}
        {h.changes && (
          <>
            <dt>{t('改了什麼')}</dt>
            <dd>
              <TextWithShas text={h.changes} />
            </dd>
          </>
        )}
        {h.caution && (
          <>
            <dt>{t('注意事項')}</dt>
            <dd>
              <TextWithShas text={h.caution} />
            </dd>
          </>
        )}
      </dl>
    </section>
  );
}

export function CardLinksSection({
  card,
  onOpenCard,
  onOpenLinkModal,
  canEdit,
}: {
  card: CardDetail;
  onOpenCard?: (cardId: string) => void;
  onOpenLinkModal?: () => void;
  canEdit: boolean;
}) {
  const blockedBy = card.links?.blockedBy ?? [];
  const blocks = card.links?.blocks ?? [];
  const related = card.links?.related ?? [];
  const hasAny = blockedBy.length > 0 || blocks.length > 0 || related.length > 0;

  if (!hasAny && !canEdit) return null;

  const renderGroup = (label: string, list: Array<{ cardId: string; status?: string; title?: string }>) => {
    if (!list.length) return null;
    return (
      <div className="link-group">
        <span className="muted small">{label}</span>
        <div className="link-chips">
          {list.map(item => (
            <button
              key={item.cardId}
              type="button"
              className="cap"
              data-st={item.status || ''}
              onClick={() => onOpenCard?.(item.cardId)}
            >
              {item.cardId}
              {item.title ? ` · ${item.title}` : ''}
            </button>
          ))}
        </div>
      </div>
    );
  };

  return (
    <section className="dlinks" data-testid="card-links">
      <div className="dlinks-head">
        <h3 className="small">{t('關聯卡片')}</h3>
        {canEdit && onOpenLinkModal && (
          <button type="button" className="btn small" onClick={onOpenLinkModal}>
            {t('管理關聯')}
          </button>
        )}
      </div>
      {hasAny ? (
        <>
          {renderGroup(t('等這些卡完成'), blockedBy)}
          {renderGroup(t('卡住這些卡'), blocks)}
          {renderGroup(t('相關卡片'), related)}
        </>
      ) : (
        <p className="muted small">{t('還沒有關聯卡片')}</p>
      )}
    </section>
  );
}

type LinkedMsgState =
  | { status: 'loading' }
  | { status: 'ok'; text: string; authorName: string; createdAt: string }
  | { status: 'gone' }
  | { status: 'error' };

export function CardTimeline({ card }: { card: CardDetail }) {
  const logs = card.log ?? [];
  const notes = card.notes ?? [];
  const attachments = card.attachments ?? [];
  const messageIds = card.messageIds ?? [];
  const [showAll, setShowAll] = useState(false);
  const [msgStates, setMsgStates] = useState<Record<string, LinkedMsgState>>({});

  const loadMessage = useCallback(
    async (mid: string, signal?: { cancelled: boolean }, markLoading = false) => {
      if (markLoading) setMsgStates(prev => ({ ...prev, [mid]: { status: 'loading' } }));
      try {
        const m = await api<{ text?: string; author?: { name?: string }; createdAt?: string }>(
          `/api/messages/${encodeURIComponent(mid)}`,
        );
        if (signal?.cancelled) return;
        setMsgStates(prev => ({
          ...prev,
          [mid]: {
            status: 'ok',
            text: m.text || '',
            authorName: m.author?.name || '',
            createdAt: m.createdAt || '',
          },
        }));
      } catch (err) {
        if (signal?.cancelled) return;
        const code = (err as ApiError).status;
        setMsgStates(prev => ({
          ...prev,
          [mid]: { status: code === 404 || code === 403 ? 'gone' : 'error' },
        }));
      }
    },
    [],
  );

  useEffect(() => {
    const signal = { cancelled: false };
    if (!messageIds.length) {
      return () => {
        signal.cancelled = true;
      };
    }

    const queue = [...messageIds];
    const runBatch = async () => {
      while (queue.length && !signal.cancelled) {
        const batch = queue.splice(0, 6);
        await Promise.all(batch.map(id => loadMessage(id, signal, false)));
      }
    };
    void runBatch();
    return () => {
      signal.cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card.cardId, messageIds.join(',')]);

  const items = [
    ...logs.map((l, i) => ({
      id: `log-${i}-${l.at}`,
      at: l.at,
      by: typeof l.by === 'string' ? l.by : (l.by?.name ?? ''),
      via: l.via || '',
      text: /^建立卡片/.test(l.text) ? L('建了這張卡', 'created this card') : l.text,
      kind: 'log' as const,
      files: [] as typeof attachments,
    })),
    ...notes.map((n, i) => ({
      id: n.noteId || `note-${i}-${n.at}`,
      at: n.at,
      by: n.by?.name || '',
      via: L('紀錄（只存卡上）', 'Note (card only)'),
      text: n.text,
      kind: 'note' as const,
      files: n.noteId ? attachments.filter(a => a.noteId === n.noteId) : [],
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  if (!items.length && !messageIds.length) return null;

  const visibleMessages = showAll || messageIds.length <= 20 ? messageIds : messageIds.slice(-20);
  const reportMsgId = card.report?.messageId || (messageIds.length ? messageIds[messageIds.length - 1] : '');

  return (
    <section className="dtimeline timeline" data-testid="card-timeline">
      <h3 className="small">
        {t('動態與紀錄')}
        {reportMsgId && (
          <>
            {' '}
            <button
              type="button"
              className="link small"
              data-ver-report={reportMsgId}
              onClick={() => {
                window.location.assign(`/p/${encodeURIComponent(card.project)}/messages#msg-${reportMsgId}`);
              }}
            >
              {card.report ? L('看回報', 'View report') : L('看訊息串', 'View thread')}
            </button>
          </>
        )}
      </h3>
      {messageIds.length > 20 && !showAll && (
        <div style={{ marginBottom: 6 }}>
          <button type="button" className="btn small" data-act="log-all" onClick={() => setShowAll(true)}>
            {L(`顯示全部 ${messageIds.length} 則相關訊息`, `Show all ${messageIds.length} messages`)}
          </button>
        </div>
      )}
      {visibleMessages.length > 0 && (
        <ul className="timeline-list">
          {visibleMessages.map(mid => {
            const st = msgStates[mid];
            return (
              <li key={mid} className="tl-item dmsg">
                {!st || st.status === 'loading' ? (
                  <span className="muted small">{L('訊息載入中…', 'Loading message…')}</span>
                ) : st.status === 'gone' ? (
                  <span className="muted small">
                    {L('訊息已刪除或無法查看', 'This message was deleted or is unavailable')}
                  </span>
                ) : st.status === 'error' ? (
                  <span className="muted small">
                    {L('訊息載入失敗', 'Could not load the message')}{' '}
                    <button
                      type="button"
                      className="link small"
                      data-tl-retry={mid}
                      onClick={() => void loadMessage(mid, undefined, true)}
                    >
                      {L('重試', 'Retry')}
                    </button>
                  </span>
                ) : (
                  <>
                    <span className="muted small">
                      {st.authorName} · {shortAt(st.createdAt)}
                    </span>
                    <p className="small dmsg-text" data-jump-msg={mid}>
                      <TextWithShas text={st.text} />
                    </p>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {items.length > 0 && (
        <ul className="timeline-list">
          {items.map(item => (
            <li key={item.id} className={`tl-item tl-${item.kind}`}>
              <span className="muted small">
                {shortAt(item.at)}
                {item.by ? ` · ${item.by}` : ''}
                {item.via ? `（${item.via}）` : ''}
              </span>
              <p className="small">
                <TextWithShas text={item.text} />
              </p>
              {item.files.length > 0 && (
                <div className="tl-files row wrap">
                  {item.files.map(f => (
                    <span key={f.docId} className="muted small" data-note-file={f.docId}>
                      {f.name}
                    </span>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
