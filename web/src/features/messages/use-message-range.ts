import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../shared/api/api';
import { keys } from '../../shared/api/keys';
import { rangeBounds, type TimeFilter } from './logic';
import type { MsgItem } from './types';

// 時間範圍一次最多連續取幾頁（每頁 300 則），超過就提示縮小日期
const RANGE_MAX_PAGES = 10;

/** 選了時間範圍時直接向伺服器依 since／until 分頁補齊訊息，並與已載入清單合併去重 */
export function useMessageRange(allMsgs: MsgItem[], range: TimeFilter) {
  const bounds = useMemo(() => rangeBounds(range), [range]);
  const query = useQuery({
    queryKey: [...keys.messages(), 'range', bounds?.since ?? '', bounds?.until ?? ''],
    enabled: !!bounds,
    staleTime: 30_000,
    queryFn: async () => {
      const found: MsgItem[] = [];
      let beforeId = '';
      let more = false;
      for (let page = 0; page < RANGE_MAX_PAGES; page += 1) {
        const qs = new URLSearchParams({ limit: '300' });
        if (bounds?.since) qs.set('since', bounds.since);
        if (bounds?.until) qs.set('until', bounds.until);
        if (beforeId) qs.set('beforeId', beforeId);
        const res = await api<{ items: MsgItem[]; hasMore?: boolean }>(`/api/messages?${qs.toString()}`);
        const items = res.items ?? [];
        found.unshift(...items);
        more = !!res.hasMore && items.length > 0;
        if (!more) break;
        beforeId = items[0]!.messageId;
      }
      return { items: found, more };
    },
  });

  const poolMsgs = useMemo(() => {
    const extra = bounds ? (query.data?.items ?? []) : [];
    if (!extra.length) return allMsgs;
    const seen = new Set(allMsgs.map(m => m.messageId));
    const merged = [...allMsgs, ...extra.filter(m => !seen.has(m.messageId))];
    return merged.sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0));
  }, [allMsgs, bounds, query.data?.items]);

  return {
    bounds,
    poolMsgs,
    rangeLoading: !!bounds && query.isLoading,
    rangeError: query.isError ? (query.error as Error) : null,
    rangeMore: !!query.data?.more,
    retryRange: () => void query.refetch(),
  };
}
