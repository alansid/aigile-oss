// 工作頁的查詢與寫入
import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../../shared/api/api';
import { keys } from '../../../shared/api/keys';
import { loadArchivedCards, loadReviewCards } from '../../../shared/cards';
import { toast } from '../../../shared/ui/toast';
import type { ColumnSetting } from './logic';

const NO_COLUMNS: ColumnSetting[] = [];

/** 專案自訂的看板欄；預設版面回空陣列 */
export function useBoardColumns(project: string, enabled: boolean) {
  const query = useQuery({
    queryKey: keys.boardColumns(project),
    queryFn: async () => {
      const result = await api<{ items: ColumnSetting[]; defaultLayout?: boolean }>(
        `/api/projects/${encodeURIComponent(project)}/statuses`,
      );
      return result.defaultLayout ? NO_COLUMNS : result.items;
    },
    enabled,
    staleTime: 60_000,
  });
  const error = query.error as ApiError | null;
  useEffect(() => {
    if (error && error.status !== 404) toast(error.message);
  }, [error]);
  return query.data ?? NO_COLUMNS;
}

export function useArchived() {
  const client = useQueryClient();
  const load = useMutation({
    mutationFn: (more: boolean) => loadArchivedCards(client, more),
    onError: err => toast(err.message),
  });
  return { loading: load.isPending, load: load.mutate };
}

export function useReviewMore(project: string) {
  const client = useQueryClient();
  const load = useMutation({
    mutationFn: (want: number) => loadReviewCards(client, project, want),
    onError: err => toast(err.message),
  });
  return { loading: load.isPending, load: load.mutate };
}
