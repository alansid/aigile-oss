import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../shared/api/api';
import { keys } from '../../shared/api/keys';
import { t } from '../../shared/i18n';
import { toast } from '../../shared/ui/toast';
import type { DmMessage, RoleProposal } from './types';

interface DmPage {
  items: DmMessage[];
  nextAfter?: number;
  hasMore?: boolean;
  canSend?: boolean;
  reason?: string;
}

/**
 * 一段私訊。伺服器從舊到新分頁給，所以照舊版用游標接著抓（每次只抓上次之後的），
 * 否則超過一頁就永遠看不到新的。關掉對話就丟掉快取，下次從頭讀（提案狀態才是新的）
 */
export function useDmThread(aiId: string | null) {
  const qc = useQueryClient();
  const key = ['dm-thread', aiId];
  return useQuery({
    queryKey: key,
    queryFn: async () => {
      const before = qc.getQueryData<DmPage>(key);
      let items = before?.items ?? [];
      let after = before?.nextAfter ?? 0;
      let page: DmPage;
      do {
        page = await api<DmPage>(`/api/dm?aiId=${encodeURIComponent(aiId!)}&after=${after}`);
        const seen = new Set(items.map(d => d.dmId));
        items = [...items, ...(page.items ?? []).filter(d => !seen.has(d.dmId))];
        after = page.nextAfter ?? after;
      } while (page.hasMore);
      return { items, nextAfter: after, canSend: page.canSend, reason: page.reason };
    },
    enabled: !!aiId,
    // 對話開著才每 10 秒看一次新私訊（舊版同）
    refetchInterval: 10_000,
    gcTime: 0,
  });
}

export interface RpAction {
  id: string;
  action: 'create' | 'skip';
  body?: Record<string, string>;
}

/** 角色提案「建立角色」「不要」。onDone：成功後（關彈窗） */
export function useRoleProposalAction(aiId: string | null, onDone: (id: string) => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action, body = {} }: RpAction) =>
      api<{ proposal: RoleProposal }>(`/api/role-proposals/${encodeURIComponent(id)}/${action}`, {
        method: 'POST',
        body,
      }),
    onSuccess: async ({ proposal }, { id, action }) => {
      const key = ['dm-thread', aiId];
      await qc.cancelQueries({ queryKey: key }); // 免得還在路上的舊資料蓋掉結果
      qc.setQueryData<{ items: DmMessage[] }>(key, old =>
        old
          ? {
              ...old,
              items: old.items.map(d =>
                d.roleProposal?.proposalId === id ? { ...d, roleProposal: proposal } : d,
              ),
            }
          : old,
      );
      onDone(id);
      void qc.invalidateQueries({ queryKey: keys.dmSummary() });
      if (action === 'create') {
        await qc.invalidateQueries({ queryKey: keys.projects() });
        toast(t(`已建立「${proposal.draft.role}」，只在${proposal.projectName}的角色選單`));
      } else toast(t('已略過'));
    },
    onError: (error: Error) => toast(error.message),
  });
}
export type RoleProposalAction = ReturnType<typeof useRoleProposalAction>;
