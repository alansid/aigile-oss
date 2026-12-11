import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../../../../shared/api/api';
import type { Card } from '../../../../shared/cards';
import { L } from '../../../../shared/i18n';
import { ageDays } from '../../format';

export type AttentionGroup = 'answer' | 'verify' | 'approve';

export interface AttentionRowModel {
  id: string;
  group: AttentionGroup;
  title: string;
  at: string;
  source: string;
  openSource?: () => void;
  focusKey?: string;
  actions?: (openDetail: () => void) => ReactNode;
  content?: ReactNode;
}

type ClosedRow = Pick<AttentionRowModel, 'id' | 'group' | 'title' | 'focusKey'> & {
  status: 'answered' | 'expired';
  name?: string;
  text?: string;
  by?: string;
};

const expired = (row: AttentionRowModel): ClosedRow => ({
  id: row.id,
  group: row.group,
  title: row.title,
  focusKey: row.focusKey,
  status: 'expired',
});

function waitTime(at: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(at)) / 60_000));
  if (!minutes) return L('剛開始等', 'Just started waiting');
  if (minutes < 60) return L(`等 ${minutes} 分鐘`, `Waiting ${minutes} minute${minutes === 1 ? '' : 's'}`);
  if (minutes < 1440) {
    const hours = Math.floor(minutes / 60);
    return L(`等 ${hours} 小時`, `Waiting ${hours} hour${hours === 1 ? '' : 's'}`);
  }
  const days = Math.floor(minutes / 1440);
  return L(`等 ${days} 天`, `Waiting ${days} day${days === 1 ? '' : 's'}`);
}

export function useClosedAttention(
  rows: AttentionRowModel[],
  ready: boolean,
  scope: string,
  meId: string,
  cards: Card[],
) {
  const previous = useRef<{ scope: string; rows: AttentionRowModel[] } | undefined>(undefined);
  const handled = useRef(new Set<string>());
  const timers = useRef<number[]>([]);
  const [closed, setClosed] = useState<ClosedRow[]>([]);
  useEffect(() => {
    const pendingTimers = timers.current;
    return () => pendingTimers.forEach(id => window.clearTimeout(id));
  }, []);

  useEffect(() => {
    if (!ready) return;
    const prior = previous.current;
    previous.current = { scope, rows };
    if (prior?.scope !== scope) {
      handled.current.clear();
      setClosed([]);
      return;
    }
    const currentIds = new Set(rows.map(row => row.id));
    const missing = prior.rows.filter(row => !currentIds.has(row.id) && !handled.current.delete(row.id));
    if (!missing.length) return;

    const retain = (recent: ClosedRow[]) => {
      if (!recent.length || previous.current?.scope !== scope) return;
      const visible = new Set(previous.current.rows.map(row => row.id));
      const finished = recent.filter(row => !visible.has(row.id) && row.by !== meId);
      if (!finished.length) return;
      const ids = new Set(finished.map(row => row.id));
      setClosed(old => [...old.filter(row => !ids.has(row.id)), ...finished]);
      timers.current.push(
        window.setTimeout(() => setClosed(old => old.filter(row => !ids.has(row.id))), 8000),
      );
    };
    retain(
      missing
        .filter(
          row =>
            row.id.startsWith('decision:') ||
            row.id.startsWith('step:') ||
            row.id.startsWith('verification:'),
        )
        .map(row => {
          const card = row.id.startsWith('decision:')
            ? cards.find(card => row.id === `decision:${card.cardId}`)
            : undefined;
          const decision = card?.decision;
          return decision?.by?.participantId && decision.result
            ? {
                ...expired(row),
                status: 'answered',
                by: decision.by.participantId,
                name: decision.by.name,
                text: decision.result,
              }
            : expired(row);
        }),
    );
    const messages = missing.filter(row => row.id.startsWith('message:')).slice(0, 40);
    if (!messages.length) return;
    const query = new URLSearchParams({
      messages: messages.map(row => row.id.slice('message:'.length)).join(','),
    });
    void api<{ items: Array<Pick<ClosedRow, 'id' | 'status' | 'by' | 'name' | 'text'>> }>(
      `/api/response-items/closed?${query}`,
    )
      .then(result => {
        const retired = new Map(result.items.map(item => [item.id, item]));
        retain(
          messages.flatMap(row =>
            retired.has(row.id) ? [{ ...expired(row), ...retired.get(row.id)! }] : [],
          ),
        );
      })
      .catch(() => {});
  }, [rows, ready, scope, meId, cards]);

  return {
    closed,
    markHandled: (id: string) => {
      handled.current.add(id);
    },
  };
}

export function AttentionRow({
  row,
  initiallyOpen = false,
}: {
  row: AttentionRowModel;
  initiallyOpen?: boolean;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const waiting = {
    answer: L('要你回', 'Your reply'),
    verify: L('要你驗', 'Your verification'),
    approve: L('要你同意', 'Your approval'),
  }[row.group];
  return (
    <article className="attention-item" data-response-item={row.id} data-attention-focus={row.focusKey}>
      <div className="attention-row">
        <div className="attention-summary">
          <button
            type="button"
            className="attention-question"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {row.title}
          </button>
          <div className="attention-meta">
            {row.openSource ? (
              <button type="button" className="attention-source" onClick={row.openSource}>
                {row.source}
              </button>
            ) : (
              <span className="attention-source">{row.source}</span>
            )}
            <span>{waiting}</span>
            {row.at && (
              <time dateTime={row.at} className={ageDays(row.at) > 1 ? 'attention-overdue' : undefined}>
                {waitTime(row.at)}
              </time>
            )}
          </div>
        </div>
        {row.actions && <div className="attention-actions">{row.actions(() => setOpen(true))}</div>}
      </div>
      {open && row.content && <div className="attention-detail">{row.content}</div>}
    </article>
  );
}

export function ClosedAttentionRow({ row }: { row: ClosedRow }) {
  const label =
    row.status === 'answered'
      ? row.name
        ? L(`已由 ${row.name} 回答`, `Answered by ${row.name}`)
        : L('已由其他成員回答', 'Answered by another member')
      : L('已過期', 'Expired');
  return (
    <div className="attention-closed" role="status" data-response-closed={row.status}>
      <b>{label}</b> · {row.title}
      {row.text && <span> · {row.text}</span>}
    </div>
  );
}
