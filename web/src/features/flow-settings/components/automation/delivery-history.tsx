// 送出紀錄：一頁 20 筆；能管理的人可以展開看內容、再送一次
import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../../shared/api/api';
import { L, t } from '../../../../shared/i18n';
import { confirmDialog } from '../../../../shared/ui/confirm';
import { toast } from '../../../../shared/ui/toast';
import { eventName, fmtTime } from './labels';
import { RequestDetails } from './sent-request';
import type { DeliveryDetail, DeliveryItem } from './types';

const base = (project: string) => `/api/projects/${encodeURIComponent(project)}/flow-ext/deliveries`;

interface Props {
  project: string;
  /** 空字串＝全部連線 */
  connection: string;
  canManage: boolean;
}

export function DeliveryHistory({ project, connection, canManage }: Props) {
  const qc = useQueryClient();
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useInfiniteQuery({
    queryKey: ['flow-ext-deliveries', project, connection],
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams();
      if (connection) q.set('connection', connection);
      if (pageParam) q.set('before', pageParam);
      return api<{ items: DeliveryItem[]; next: string | null }>(`${base(project)}?${q}`);
    },
    initialPageParam: '',
    getNextPageParam: page => page.next ?? undefined,
    staleTime: 0,
  });
  const replay = useMutation({
    mutationFn: (id: string) =>
      api(`${base(project)}/${encodeURIComponent(id)}/replay`, { method: 'POST', body: {} }),
    onSuccess: () => {
      toast(L('已排入重送', 'Queued to send again'));
      void qc.invalidateQueries({ queryKey: ['flow-ext-deliveries', project] });
    },
    onError: (err: Error) => toast(err.message),
  });

  async function askReplay(id: string) {
    const ok = await confirmDialog({
      title: L('再送一次？', 'Send again?'),
      message: L('對方會收到同一筆通知內容。', 'The recipient will get the same notification content.'),
      confirmText: L('再送一次', 'Send again'),
    });
    if (ok) replay.mutate(id);
  }

  const items = list.data?.pages.flatMap(p => p.items) ?? [];
  const status: Record<string, string> = {
    ok: L('成功', 'Delivered'),
    failed: L('失敗', 'Failed'),
    queued: L('稍後再試', 'Pending'),
    sending: L('送出中', 'Sending'),
  };
  return (
    <div data-testid="fa-history">
      {list.error && (
        <p role="alert" className="error">
          {(list.error as Error).message}
        </p>
      )}
      {!items.length && !list.isFetching && !list.error && (
        <p className="muted small">{L('還沒有送出紀錄。', 'No delivery records yet.')}</p>
      )}
      <ul className="fa-history">
        {items.map(item => {
          const what = [item.card, item.event && eventName(item.event), !connection && item.name]
            .filter(Boolean)
            .join(' · ');
          const tone = item.state === 'failed' ? 'fail' : item.state === 'ok' ? 'ok' : '';
          const label = (
            <>
              <span className={`fa-st ${tone}`}>
                <span>{status[item.state] ?? item.state}</span>
              </span>
              <span>{what}</span>
              <time dateTime={item.at}>{fmtTime(item.at)}</time>
            </>
          );
          return (
            <li key={item.id}>
              {canManage ? (
                <button
                  type="button"
                  className="fa-logrow"
                  data-fa-detail={item.id}
                  aria-expanded={openId === item.id}
                  onClick={() => setOpenId(openId === item.id ? null : item.id)}
                >
                  {label}
                </button>
              ) : (
                <div className="fa-logrow">{label}</div>
              )}
              {openId === item.id && (
                <Detail
                  project={project}
                  id={item.id}
                  busy={replay.isPending}
                  onReplay={() => void askReplay(item.id)}
                />
              )}
            </li>
          );
        })}
      </ul>
      {list.isFetching && (
        <p className="muted small" role="status">
          {t('讀取中…')}
        </p>
      )}
      {list.hasNextPage && (
        <button type="button" className="btn small" onClick={() => void list.fetchNextPage()}>
          {L('更早的紀錄', 'Older records')}
        </button>
      )}
    </div>
  );
}

function Detail(props: { project: string; id: string; busy: boolean; onReplay: () => void }) {
  const { project, id, busy, onReplay } = props;
  const { data, error } = useQuery({
    queryKey: ['flow-ext-delivery', project, id],
    queryFn: () => api<DeliveryDetail>(`${base(project)}/${encodeURIComponent(id)}`),
  });
  if (error)
    return (
      <p className="error" role="alert">
        {(error as Error).message}
      </p>
    );
  if (!data) return null;
  const tries = data.tries ?? 0;
  return (
    <div className="fa-logdetail">
      {data.error && (
        <p className="error" data-nt="">
          {data.error}
        </p>
      )}
      {data.status ? (
        <p className="muted small">
          HTTP {data.status} · {data.ms} ms
          {tries > 1 && ` · ${L(`共試 ${tries} 次`, `${tries} attempts`)}`}
        </p>
      ) : null}
      <RequestDetails request={data.request} kind={data.kind} />
      {data.response && (
        <details>
          <summary>{L('對方的回應', 'Response')}</summary>
          <pre data-nt="">{data.response}</pre>
        </details>
      )}
      {data.canReplay && (
        <button className="btn small" type="button" disabled={busy} onClick={onReplay}>
          {L('再送一次', 'Send again')}
        </button>
      )}
    </div>
  );
}
