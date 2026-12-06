// 卡片抽屜內的時間軸、交接資訊、關聯卡片與母子卡清單
import { Fragment, useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../../../shared/api/api';
import { L, t } from '../../../shared/i18n';
import { toast } from '../../../shared/ui/toast';
import { CardText } from '../../messages/components/card-text';
import { cardDisplayStatus } from '../logic';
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

function TextWithShas({ text, onOpenCard }: { text: string; onOpenCard?: (cardId: string) => void }) {
  const parts = text.split(SHA40_SPLIT_RE);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <ShaChip key={`${part}-${i}`} sha={part} />
        ) : onOpenCard ? (
          <CardText key={i} text={part} onOpenCard={onOpenCard} plain />
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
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
      <>
        <div className="clinks-g muted small">{label}</div>
        <ul>
          {list.map(item => (
            <li key={item.cardId} className="clink">
              <button
                type="button"
                className="link clink-id"
                data-link-card={item.cardId}
                onClick={() => onOpenCard?.(item.cardId)}
              >
                {item.cardId}
              </button>
              <span className="clink-t" data-nt title={item.title || ''}>
                {item.title || ''}
              </span>
              {item.status && (
                <span className="lk-st" data-st={item.status}>
                  {cardDisplayStatus({ type: '工作', status: item.status })}
                </span>
              )}
            </li>
          ))}
        </ul>
      </>
    );
  };

  return (
    <section
      className={`clinks${hasAny ? '' : ' clinks-none'}`}
      data-testid="card-links"
      aria-label={L('關聯', 'Links')}
    >
      <div className="clinks-head">
        <b>{L('關聯', 'Links')}</b>
        {canEdit && onOpenLinkModal && (
          <button type="button" className="btn small" data-act="link-add" onClick={onOpenLinkModal}>
            {L('＋ 加關聯', '+ Add link')}
          </button>
        )}
      </div>
      {hasAny && (
        <>
          {renderGroup(L('前置卡（這張要等它）', 'Blocked by'), blockedBy)}
          {renderGroup(L('這張擋住', 'Blocks'), blocks)}
          {renderGroup(L('相關卡片', 'Related'), related)}
        </>
      )}
    </section>
  );
}

type LinkedMsgState =
  | { status: 'loading' }
  | { status: 'ok'; text: string; authorName: string; createdAt: string }
  | { status: 'gone' }
  | { status: 'error' };

export function CardTimeline({
  card,
  onOpenCard,
}: {
  card: CardDetail;
  onOpenCard?: (cardId: string) => void;
}) {
  const logs = card.log ?? [];
  const notes = card.notes ?? [];
  const attachments = card.attachments ?? [];
  const messageIds = card.messageIds ?? [];
  const [showAll, setShowAll] = useState(false);
  const [tlFilter, setTlFilter] = useState<'all' | 'msg' | 'flow'>('all');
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

  const tlItems = [
    ...messageIds.map(mid => {
      const st = msgStates[mid];
      return {
        id: `msg-${mid}`,
        at: st?.status === 'ok' ? st.createdAt : '',
        kind: 'msg' as const,
        cat: 'msg' as const,
        mid,
        st,
      };
    }),
    ...notes.map((n, i) => ({
      id: n.noteId || `note-${i}-${n.at}`,
      at: n.at,
      kind: 'note' as const,
      cat: 'msg' as const,
      by: n.by?.name || '',
      text: n.text,
      files: n.noteId ? attachments.filter(a => a.noteId === n.noteId) : [],
    })),
    ...attachments
      .filter(a => !a.noteId)
      .map((a, i) => ({
        id: `file-${a.docId || i}`,
        at: a.createdAt || '',
        kind: 'file' as const,
        cat: 'msg' as const,
        file: a,
      })),
    ...logs.map((l, i) => ({
      id: `log-${i}-${l.at}`,
      at: l.at,
      by: typeof l.by === 'string' ? l.by : (l.by?.name ?? ''),
      text: /^建立卡片/.test(l.text) ? L('建了這張卡', 'created this card') : l.text,
      kind: 'sys' as const,
      cat: 'flow' as const,
    })),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)));

  if (!tlItems.length) return null;

  const msgN = tlItems.filter(x => x.cat === 'msg').length;
  const flowN = tlItems.filter(x => x.cat === 'flow').length;
  const filtered = tlFilter === 'all' ? tlItems : tlItems.filter(x => x.cat === tlFilter);
  const visible = showAll || filtered.length <= 20 ? filtered : filtered.slice(0, 20);
  const reportMsgId = card.report?.messageId || (messageIds.length ? messageIds[messageIds.length - 1] : '');

  const hm = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  const dayKey = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  };
  const dayLabel = (iso: string) => {
    const d = new Date(iso);
    const now = new Date();
    const y = new Date(now);
    y.setDate(now.getDate() - 1);
    const md = `${d.getMonth() + 1}/${d.getDate()}`;
    if (d.toDateString() === now.toDateString()) return L(`今天 ${md}`, `Today ${md}`);
    if (d.toDateString() === y.toDateString()) return L(`昨天 ${md}`, `Yesterday ${md}`);
    const wdZh = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'][d.getDay()];
    const wdEn = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
    return L(`${md}（${wdZh}）`, `${md} (${wdEn})`);
  };

  let lastDay = '';

  return (
    <section className="dtimeline" data-testid="card-timeline">
      <div className="tl-bar">
        <div className="group-title">
          {L('時間軸', 'Timeline')} · {tlItems.length}
          {reportMsgId && (
            <>
              {' '}
              <button
                type="button"
                className="link small"
                data-ver-report={reportMsgId}
                onClick={() => {
                  window.location.assign(
                    `/p/${encodeURIComponent(card.project)}/messages#msg-${reportMsgId}`,
                  );
                }}
              >
                {card.report ? L('看回報', 'View report') : L('看訊息串', 'View thread')}
              </button>
            </>
          )}
        </div>
        <div className="tl-filters" role="group" aria-label={L('篩選時間軸', 'Filter timeline')}>
          <button
            type="button"
            className="tl-flt"
            data-act="tl-filter"
            data-filter="all"
            aria-pressed={tlFilter === 'all'}
            onClick={() => setTlFilter('all')}
          >
            {L('全部', 'All')}
          </button>
          <button
            type="button"
            className="tl-flt"
            data-act="tl-filter"
            data-filter="msg"
            aria-pressed={tlFilter === 'msg'}
            onClick={() => setTlFilter('msg')}
          >
            {L('訊息', 'Message')} {msgN}
          </button>
          <button
            type="button"
            className="tl-flt"
            data-act="tl-filter"
            data-filter="flow"
            aria-pressed={tlFilter === 'flow'}
            onClick={() => setTlFilter('flow')}
          >
            {L('流程', 'Flow')} {flowN}
          </button>
        </div>
      </div>

      <ol className="timeline">
        {visible.length === 0 ? (
          <li className="muted small">{L('還沒有任何動靜。', 'No activity yet.')}</li>
        ) : (
          visible.map(item => {
            const dk = dayKey(item.at);
            const showDay = !!dk && dk !== lastDay;
            if (dk) lastDay = dk;
            const nodeCls = item.kind === 'msg' || item.kind === 'note' ? 'dot-msg' : 'dot-sys';
            return (
              <Fragment key={item.id}>
                {showDay && (
                  <li className="tl-day">
                    <span className="tl-t" />
                    <span className="tl-axis" />
                    <span className="tl-day-t">{dayLabel(item.at)}</span>
                  </li>
                )}
                <li className={`tl-row tl-${item.kind}`}>
                  <span className="tl-t">{hm(item.at)}</span>
                  <span className="tl-axis">
                    <i className={`tl-node ${nodeCls}`} aria-hidden="true" />
                  </span>
                  <div className="tl-c">
                    {item.kind === 'msg' ? (
                      <div className="tl-card">
                        {!item.st || item.st.status === 'loading' ? (
                          <span className="muted small">{L('訊息載入中…', 'Loading message…')}</span>
                        ) : item.st.status === 'gone' ? (
                          <span className="muted small">
                            {L('訊息已刪除或無法查看。', 'This message was deleted or is unavailable.')}
                          </span>
                        ) : item.st.status === 'error' ? (
                          <span className="muted small">
                            {L('訊息載入失敗。', 'Could not load the message.')}{' '}
                            <button
                              type="button"
                              className="link small"
                              data-tl-retry={item.mid}
                              onClick={() => void loadMessage(item.mid, undefined, true)}
                            >
                              {L('重試', 'Retry')}
                            </button>
                          </span>
                        ) : (
                          <>
                            <div className="tl-card-h">
                              <b data-nt>{item.st.authorName}</b>
                              <span className="tl-badge">{L('回覆', 'Reply')}</span>
                            </div>
                            <div className="tl-card-b" data-nt>
                              <TextWithShas text={item.st.text} onOpenCard={onOpenCard} />
                            </div>
                          </>
                        )}
                      </div>
                    ) : item.kind === 'note' ? (
                      <div className="tl-card">
                        <div className="tl-card-h">
                          <b data-nt>{item.by}</b>
                          <span className="tl-badge">{L('紀錄（只存卡上）', 'Note (card only)')}</span>
                        </div>
                        <div className="tl-card-b" data-nt>
                          <TextWithShas text={item.text} onOpenCard={onOpenCard} />
                        </div>
                        {item.files.length > 0 && (
                          <div className="tl-files">
                            {item.files.map(f => (
                              <span key={f.docId} className="muted small" data-note-file={f.docId}>
                                {f.name}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : item.kind === 'file' ? (
                      <div className="tl-sysline">
                        <b data-nt="name">{item.file.uploader?.name || ''}</b> {L('附加', 'attached')}{' '}
                        <span className="muted small" data-note-file={item.file.docId}>
                          {item.file.name}
                        </span>
                      </div>
                    ) : (
                      <div className="tl-sysline">
                        <b data-nt>{item.by || L('系統', 'System')}</b> <TextWithShas text={item.text} />
                      </div>
                    )}
                  </div>
                </li>
              </Fragment>
            );
          })
        )}
      </ol>

      {filtered.length > 20 && (
        <button
          type="button"
          className="link small tl-more"
          data-act="log-all"
          onClick={() => setShowAll(v => !v)}
        >
          {showAll
            ? L('只看最近 20 筆', 'Show latest 20')
            : L(`看更早的 ${filtered.length - 20} 筆`, `Show ${filtered.length - 20} older`)}
        </button>
      )}
    </section>
  );
}
