// 收件匣的寫入。成功後重讀受影響的資料（舊版 loadTeam／loadNotes／syncCards）
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../shared/api/api';
import { keys } from '../../shared/api/keys';
import { syncCardsIncremental, upsertCardInCache, type Card } from '../../shared/cards';
import { L, t } from '../../shared/i18n';
import type { AccountNotice, NotesBundle } from '../../shared/todo';
import { toast } from '../../shared/ui/toast';

interface ResponseItem {
  id: string;
  category: 'answer' | 'verify' | 'approve';
  createdAt?: string;
  question?: string;
  source: { type: string; id: string; cardIds: string[]; stepId?: string };
}

export function useResponseItems() {
  return useQuery({
    queryKey: [...keys.team(), 'response-items'],
    queryFn: () => api<{ items: ResponseItem[] }>('/api/response-items'),
    staleTime: 30_000,
  });
}

export function useInboxWrites() {
  const client = useQueryClient();

  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: keys.team() }),
      client.invalidateQueries({ queryKey: keys.notifications() }),
      client.invalidateQueries({ queryKey: keys.suggestions() }),
      syncCardsIncremental(client).catch(() => {}), // 卡片同步失敗等下一輪
    ]);

  const dropNotices = (match: (n: NotesBundle['notices'][number]) => boolean) =>
    client.setQueryData<NotesBundle>(keys.notifications(), old =>
      old ? { ...old, notices: old.notices.filter(n => !match(n)) } : old,
    );

  /** 按下立即移除、背景送出（每 100 則一批），失敗才重讀回來 */
  async function ackNotes(ids: string[], done?: string) {
    const list = [...new Set(ids)];
    if (!list.length) return;
    const gone = new Set(list);
    dropNotices(n => gone.has(n.notificationId));
    if (done) toast(done);
    const chunks: string[][] = [];
    for (let i = 0; i < list.length; i += 100) chunks.push(list.slice(i, i + 100));
    const results = await Promise.allSettled(
      chunks.map(notificationIds =>
        api('/api/notifications/ack', { method: 'POST', body: { notificationIds } }),
      ),
    );
    const failed = results.find(r => r.status === 'rejected');
    if (failed) toast(L('沒有標成已讀：', 'Not marked as read: ') + failed.reason.message);
    await client.invalidateQueries({ queryKey: keys.notifications() });
  }

  async function readAccountNotice(id: string) {
    client.setQueryData<AccountNotice[]>(keys.accountNotices(), old =>
      old?.filter(notice => notice.id !== id),
    );
    try {
      await api('/api/me/notices/read', { method: 'POST', body: { ids: [id] } });
    } catch (err) {
      toast((err as Error).message);
      await client.invalidateQueries({ queryKey: keys.accountNotices() });
    }
  }

  async function patchCard(card: Card, body: Record<string, unknown>, onPatched?: () => void) {
    try {
      const next = await api<Card>(`/api/cards/${encodeURIComponent(card.cardId)}`, {
        method: 'PATCH',
        body: { ...body, version: card.version },
      });
      onPatched?.();
      upsertCardInCache(client, next, { keepLinks: true });
      return true;
    } catch (err) {
      toast((err as Error).message);
      await syncCardsIncremental(client).catch(() => {});
      return false;
    }
  }

  /** 回一則訊息；附件與冪等鍵由呼叫端給 */
  const postMessage = (body: Record<string, unknown>) => api('/api/messages', { method: 'POST', body });

  async function resolveConfirms(ids: string[]) {
    const results = await Promise.allSettled(
      ids.map(id => api(`/api/decisions/${encodeURIComponent(id)}/resolve`, { method: 'POST' })),
    );
    const done = ids.filter((_, i) => results[i]!.status === 'fulfilled');
    const failed = results.find(r => r.status === 'rejected');
    return { done, failed: ids.length - done.length, message: failed?.reason?.message ?? '' };
  }

  async function suggestion(id: string, action: 'apply' | 'skip') {
    try {
      const card = await api<Card>(`/api/suggestions/${encodeURIComponent(id)}/${action}`, {
        method: 'POST',
        body: {},
      });
      if (action === 'apply') {
        upsertCardInCache(client, card);
        toast(t(`已採用，${card.cardId} ${card.status}`));
      } else toast(t('已略過建議'));
    } catch (err) {
      toast((err as Error).message);
    }
    await refresh();
  }

  return {
    client,
    refresh,
    ackNotes,
    readAccountNotice,
    patchCard,
    postMessage,
    resolveConfirms,
    suggestion,
  };
}
export type InboxWrites = ReturnType<typeof useInboxWrites>;
