// 專案首頁的資料：團隊狀態與伺服器算好的七天數字（概觀不用看板載入的卡，看板有張數上限）
import { useQuery } from '@tanstack/react-query';
import { api } from '../../shared/api/api';
import { keys } from '../../shared/api/keys';
import type { OverviewMember, Unanswered } from './overview-logic';

interface SlimCard {
  cardId: string;
  title: string;
  done?: { by?: { name?: string } | null; at: string };
}
export interface CardStats {
  created: number;
  done: number;
  perDay: number[];
  review: { count: number; unverified: { count: number; oldest: string | null } };
  stuck: { count: number; items: SlimCard[] };
  recentDone: SlimCard[];
}

export function useCardStats(project: string, days: Date[]) {
  const param = days.map(d => d.toISOString()).join(',');
  return useQuery({
    // 掛在 cards 底下：卡片一變就跟著重讀
    queryKey: [...keys.cards(), 'stats', project, param],
    queryFn: () =>
      api<CardStats>(
        `/api/projects/${encodeURIComponent(project)}/card-stats?days=${encodeURIComponent(param)}`,
      ),
  });
}

export function useOverviewTeam(project: string) {
  return useQuery({
    queryKey: [...keys.team(), project],
    queryFn: () =>
      api<{ members: OverviewMember[]; unanswered?: Unanswered[] }>(
        `/api/team-status?project=${encodeURIComponent(project)}`,
      ),
  });
}
