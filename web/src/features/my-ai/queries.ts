import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../shared/api/api';
import { keys } from '../../shared/api/keys';
import { toast } from '../../shared/ui/toast';
import { mergeAis } from './merge';
import type { LauncherInfo, MyAiItem, MyAiResponse } from './types';

/** 停止中、剛開正在連上、等電腦收到時每 3 秒重讀一次 */
const busy = (list: MyAiItem[]) =>
  list.some(a => a.launcher?.pendingJob || a.launcher?.window?.stopping || a.forceStop?.state === 'stopping');

export function useMyAis() {
  const launcher = useQuery({
    queryKey: keys.launcher(),
    queryFn: () => api<LauncherInfo>('/api/launcher'),
    refetchInterval: q => {
      const ais = Object.values(q.state.data?.ais ?? {});
      return ais.some(l => l.pendingJob || l.window?.stopping) ? 3000 : false;
    },
  });
  const list = useQuery({ queryKey: keys.myAis(), queryFn: () => api<MyAiResponse>('/api/my-ais') });
  const items = mergeAis(list.data?.items ?? [], launcher.data, launcher.isError);
  return {
    loaded: !!list.data,
    error: list.error,
    items,
    busy: busy(items),
    launcher: launcher.data,
    toolsOff: new Set(list.data?.toolsOff ?? []),
    reload: () => Promise.all([list.refetch(), launcher.refetch()]),
  };
}

/** 對一隻 AI 做寫入，成功後重讀名單與啟動器狀態；失敗跳 toast */
export function useAiWrite() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, path, body }: { id: string; path: string; body?: unknown }) =>
      api<unknown>(`/api/my-ais/${encodeURIComponent(id)}/${path}`, { method: 'POST', body }),
    onError: (e: Error) => toast(e.message),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.myAis() }),
        client.invalidateQueries({ queryKey: keys.launcher() }),
        client.invalidateQueries({ queryKey: keys.participants() }),
      ]),
  });
}
