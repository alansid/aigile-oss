// 「要你處理」的查詢與組合。通知、團隊狀態的鍵由 shared/live 定期失效
import { useEffect, useMemo, useRef } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api, ApiError } from '../api/api';
import { keys } from '../api/keys';
import { useProjects } from '../api/queries';
import type { Me } from '../api/types';
import { useCardsCache, useSuggestions } from '../cards';
import { t } from '../i18n';
import { useLiveStatus } from '../live';
import { useMyProjects } from '../permissions/projects';
import { dueForMe, legacyConfirms, todoByView, todoContext, todoItems } from './logic';
import { useAnswered } from './store';
import type {
  AccountNotice,
  CodeReviewAsk,
  FlowTodo,
  FlowTodoItem,
  JoinRequest,
  NoticesResponse,
  SkillReview,
  TeamStatus,
  TodoInput,
} from './types';

export const useTeamStatus = () =>
  useQuery({ queryKey: keys.team(), queryFn: () => api<TeamStatus>('/api/team-status'), staleTime: 30_000 });

/** 舊版 loadNotes：待處理通知、帳號通知，加上申請／技能／審查（一起抓，畫面不會先少一件） */
export interface NotesBundle {
  notices: NoticesResponse['items'];
  more: number;
  account: AccountNotice[];
  joins: JoinRequest[];
  skillReviews: SkillReview[];
  reviews: CodeReviewAsk[];
}
async function loadNotes(reviewer: boolean, human: boolean): Promise<NotesBundle> {
  const none = { items: [] };
  const [a, b, j, k, r] = await Promise.all([
    api<NoticesResponse>('/api/notifications?status=pending&limit=50&order=desc'),
    api<{ items: AccountNotice[] }>('/api/me/notices').catch(() => none),
    reviewer ? api<{ items: JoinRequest[] }>('/api/join-requests').catch(() => none) : none,
    reviewer ? api<{ items: SkillReview[] }>('/api/skills').catch(() => none) : none,
    human ? api<{ items: CodeReviewAsk[] }>('/api/reviews/mine').catch(() => none) : none,
  ]);
  // 加入申請在「你負責的專案」處理，這則通知不再列、直接標已讀
  const joinNotes = (b.items as AccountNotice[]).filter(n => n.kind === 'join_request');
  if (joinNotes.length)
    api('/api/me/notices/read', { method: 'POST', body: { ids: joinNotes.map(n => n.id) } }).catch(() => {});
  return {
    notices: a.items,
    more: a.hasMore ? Math.max(0, (a.total || 0) - a.items.length) : 0,
    account: (b.items as AccountNotice[]).filter(n => n.kind !== 'join_request'),
    joins: j.items,
    skillReviews: (k.items as SkillReview[]).filter(x => x.canReview),
    reviews: r.items,
  };
}

export function useNotes(me: Me) {
  const projects = useProjects().data;
  const isAdmin = !!projects?.adminId && projects.adminId === me.participantId;
  const reviewer = isAdmin || Object.values(projects?.leaders ?? {}).some(l => l.includes(me.participantId));
  return useQuery({
    queryKey: keys.notifications(),
    queryFn: () => loadNotes(reviewer, me.memberType === 'human'),
    enabled: !!projects,
    staleTime: 30_000,
  });
}

const NO_FLOW: FlowTodo = { qa: [], late: [], collections: [], delegated: [] };
const FLOW_URLS = [
  '/api/flow-qa',
  '/api/flow-v2/overdue',
  '/api/flow-collections/late',
  '/api/flow-v2/delegated',
];
/** 流程新版要我處理的：打開「要你處理」才讀（enabled），其他地方只讀快取；最多每 30 秒一次 */
export function useFlowTodo(enabled: boolean) {
  const q = useQuery({
    queryKey: [...keys.team(), 'flow-todo'] as const,
    queryFn: async (): Promise<FlowTodo> => {
      const [a, b, c, d] = await Promise.all(
        FLOW_URLS.map(path => api<{ items?: FlowTodoItem[] }>(path).catch(() => ({ items: [] }))),
      );
      return {
        qa: a!.items ?? [],
        late: b!.items ?? [],
        collections: c!.items ?? [],
        delegated: d!.items ?? [],
      };
    },
    enabled,
    staleTime: 30_000,
  });
  return q.data ?? NO_FLOW;
}

export interface CreationPolicy {
  createProjects?: 'admins' | 'members' | 'approval';
  canManage?: boolean;
}
export const useCreationPolicy = () =>
  useQuery({
    queryKey: keys.projectCreationPolicy(),
    queryFn: async (): Promise<CreationPolicy> => {
      try {
        return await api<CreationPolicy>('/api/workspace/settings');
      } catch (err) {
        const status = (err as ApiError).status;
        if (status === 403 || status === 404) return { createProjects: 'admins' };
        throw err;
      }
    },
    staleTime: Infinity,
  });

export interface CreationRequest {
  id: string;
  name: string;
  reason?: string;
}
interface RequestPage {
  items?: CreationRequest[];
  pendingTotal?: number;
  nextCursor?: string | null;
}
/** 待審建案申請（能管工作區的人）；沒有 SSE 時 10 秒、有 60 秒重讀（舊版節奏） */
export function usePendingRequests(enabled: boolean) {
  const { sseConnected } = useLiveStatus();
  const q = useInfiniteQuery({
    queryKey: keys.projectRequests(),
    queryFn: async ({ pageParam }) => {
      const query = new URLSearchParams({ scope: 'review', state: 'pending', limit: '50' });
      if (pageParam) query.set('cursor', pageParam);
      try {
        return await api<RequestPage>('/api/project-creation-requests?' + query);
      } catch (err) {
        if ([401, 403, 404].includes((err as ApiError).status ?? 0)) return { items: [], pendingTotal: 0 };
        throw err;
      }
    },
    initialPageParam: '',
    getNextPageParam: last => last.nextCursor || undefined,
    enabled,
    refetchInterval: sseConnected ? 60_000 : 10_000,
  });
  const pages = enabled ? (q.data?.pages ?? []) : [];
  const loadedPages = pages.length;
  const total = pages[0]?.pendingTotal ?? 0;
  const { fetchNextPage, hasNextPage, isFetching, isFetchNextPageError, isFetchingNextPage } = q;
  const wantedPages = useRef(1);

  // A live refresh can cancel an in-flight next page. Honor the user's click
  // again after the refresh, using the fresh cursor rather than the stale page.
  useEffect(() => {
    if (!enabled || (loadedPages > 0 && !total)) wantedPages.current = 1;
    if (enabled && hasNextPage && !isFetching && !isFetchNextPageError && loadedPages < wantedPages.current) {
      void fetchNextPage();
    }
  }, [enabled, fetchNextPage, hasNextPage, isFetching, isFetchNextPageError, loadedPages, total]);

  const items = [...new Map(pages.flatMap(p => p.items ?? []).map(x => [x.id, x])).values()];
  return {
    items,
    total,
    hasMore: hasNextPage,
    loadingMore: isFetchingNextPage,
    loadMore: () => {
      wantedPages.current = loadedPages + 1;
      if (!isFetching) void fetchNextPage();
    },
  };
}

/** [需確認] 的原文：判斷是不是已經開成決策卡、收件匣顯示全文 */
export function useConfirmTexts(ids: string[]) {
  const key = ids.slice(0, 20);
  const q = useQuery({
    queryKey: [...keys.messages(), 'confirm-texts', key.join()] as const,
    queryFn: async () => {
      const found = await Promise.all(
        key.map(id =>
          api<{ text?: string }>(`/api/messages/${encodeURIComponent(id)}`)
            .then(m => [id, m.text ?? ''] as const)
            .catch(() => null),
        ),
      );
      return new Map(found.filter(x => x !== null));
    },
    enabled: key.length > 0,
    staleTime: Infinity,
    placeholderData: previous => previous,
  });
  return q.data ?? NO_TEXTS;
}
const NO_TEXTS: ReadonlyMap<string, string> = new Map();

/** 「要你處理」全部資料與件數 */
export function useTodo(me: Me) {
  const projects = useMyProjects(me);
  const list = useProjects().data;
  const cards = useCardsCache(me.boardLimit || 200);
  const suggestions = useSuggestions();
  const team = useTeamStatus();
  const notes = useNotes(me);
  const flow = useFlowTodo(false);
  const answered = useAnswered();
  const policy = useCreationPolicy().data;
  const requests = usePendingRequests(!!policy?.canManage);
  const texts = useConfirmTexts(
    (team.data?.decisions ?? []).filter(d => !d.cardId && d.messageId).map(d => d.messageId),
  );
  const cardList = useMemo(() => Object.values(cards.data?.byId ?? {}), [cards.data?.byId]);
  const now = Math.max(cards.dataUpdatedAt, notes.dataUpdatedAt);
  const input: TodoInput = {
    meId: me.participantId,
    isHuman: me.memberType === 'human',
    mine: projects.mine,
    cards: cardList,
    cardsLoaded: !!cards.data?.loaded,
    suggestions: suggestions.data ?? [],
    team: team.data ?? null,
    notices: notes.data?.notices ?? [],
    joins: notes.data?.joins ?? [],
    skillReviews: notes.data?.skillReviews ?? [],
    reviews: notes.data?.reviews ?? [],
    flow,
    projectCodes: projects.all.map(p => p.code).filter((c): c is string => !!c),
    projects: projects.all,
    answered,
    texts,
    dueForMe: (project, at) =>
      dueForMe(list?.leaders?.[project] ?? [], me.participantId, projects.isAdmin, at, now),
  };
  const items = todoItems(input, t);
  return {
    input,
    items,
    counts: todoByView(items, projects.mine, requests.total),
    confirms: legacyConfirms(todoContext(input)),
    notes: notes.data,
    requests,
    projects,
    cards,
    ready: !!cards.data?.loaded && !!team.data && !!notes.data,
  };
}
export type Todo = ReturnType<typeof useTodo>;

export function useStartProject() {
  const policy = useCreationPolicy().data;
  const manage = !!policy?.canManage;
  return {
    may: manage || ['members', 'approval'].includes(policy?.createProjects ?? ''),
    requestOnly: !manage && policy?.createProjects === 'approval',
  };
}
