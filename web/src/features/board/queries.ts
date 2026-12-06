// 看板甲的查詢與寫入
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../shared/api/api';
import { keys } from '../../shared/api/keys';
import type { Me, Onboard, ProjectList } from '../../shared/api/types';
import { t } from '../../shared/i18n';
import { toast } from '../../shared/ui/toast';

export function useStarProject() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, starred }: { id: string; starred: boolean }) =>
      api(`/api/projects/${encodeURIComponent(id)}/preference`, { method: 'PUT', body: { starred } }),
    onSuccess: (_, { id, starred }) =>
      client.setQueryData<ProjectList>(keys.projects(), old =>
        old ? { ...old, items: old.items.map(p => (p.id === id ? { ...p, starred } : p)) } : old,
      ),
    onError: err => toast(err.message),
  });
}

const onboardKey = [...keys.participants(), 'onboard'] as const;
/** 新手上路：在總覽最多一分鐘問一次伺服器（回過訊息、AI 簽到後自動打勾） */
export function useOnboard(me: Me) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: onboardKey,
    queryFn: async () => (await api<Me>('/api/me')).onboard ?? {},
    initialData: me.onboard ?? {},
    staleTime: 60_000,
    refetchInterval: 60_000,
    enabled: !!me.onboard?.show,
  });
  const save = useMutation({
    mutationFn: (patch: { collapsed?: boolean; dismissed?: boolean }) =>
      api<{ onboard: Onboard }>('/api/me/prefs', { method: 'PUT', body: { onboard: patch } }),
    onMutate: patch => {
      const previous = client.getQueryData<Onboard>(onboardKey);
      client.setQueryData<Onboard>(onboardKey, {
        ...previous,
        ...('collapsed' in patch ? { collapsed: patch.collapsed } : {}),
        ...(patch.dismissed ? { show: false } : {}),
      });
      return { previous };
    },
    onSuccess: (r, patch) => {
      client.setQueryData(onboardKey, r.onboard);
      if (patch.dismissed) toast(t('新手上路已關掉；教學隨時可以在右上角「？ 說明」看'));
    },
    onError: (err, _, context) => {
      client.setQueryData(onboardKey, context?.previous);
      toast(err.message);
    },
  });
  return { onboard: query.data, save: save.mutate };
}

/** 總覽專案卡的「最後動態」：開頁那一段訊息 */
export function useLatestMessages() {
  return useQuery({
    queryKey: [...keys.messages(), 'latest'] as const,
    queryFn: async () =>
      (
        await api<{ items: { project?: string | null; createdAt: string }[] }>(
          '/api/messages?limit=300&span=12&min=20',
        )
      ).items,
    staleTime: 60_000,
    refetchInterval: 60_000,
  });
}

export interface Joinable {
  id: string;
  name: string;
  note?: string;
  visibility: string;
  status?: string;
  leaders?: string[];
  admin?: string;
  members?: number;
}
/** 還沒有專案的人：總覽直接列可以申請的專案 */
export function useJoinableForHub() {
  return useQuery({
    queryKey: ['joinable-projects', 'hub'] as const,
    queryFn: async () =>
      (await api<{ items: Joinable[] }>('/api/joinable-projects')).items.filter(
        p => p.visibility !== 'private',
      ),
    staleTime: 60_000,
  });
}
