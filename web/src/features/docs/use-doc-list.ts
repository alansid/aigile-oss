import { useInfiniteQuery } from '@tanstack/react-query';
import { api } from '../../shared/api/api';
import { mergeDocPages } from './logic';
import type { DocsPageRes } from './types';

export const DOC_PAGE_SIZE = 100;

/** 專案文件清單，一次一頁；篩選與搜尋都由伺服器做 */
export function useDocList(queryKey: unknown[], projectId: string, filter: Record<string, string>) {
  const q = useInfiniteQuery({
    queryKey: [...queryKey, filter],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => {
      const search = new URLSearchParams({
        ...filter,
        limit: String(DOC_PAGE_SIZE),
        offset: String(pageParam),
      });
      return api<DocsPageRes>(`/api/projects/${encodeURIComponent(projectId)}/docs?${search}`);
    },
    getNextPageParam: last => {
      const next = last.offset + last.items.length;
      return last.items.length && next < last.total ? next : undefined;
    },
    placeholderData: previous => previous,
  });
  return { ...q, list: q.data ? mergeDocPages(q.data.pages) : undefined };
}
