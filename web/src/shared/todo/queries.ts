// 「要你處理」的查詢與組合。通知、團隊狀態的鍵由 shared/live 定期失效
import { useEffect, useMemo, useRef } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api, ApiError } from '../api/api';
import { keys } from '../api/keys';
import { useProjects } from '../api/queries';
import type { Me } from '../api/types';
import { useCardsCache, useSuggestions } from '../cards';
import { L, t } from '../i18n';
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
import { isAdminOf } from '../permissions/members';

export const useTeamStatus = () =>
  useQuery({ queryKey: keys.team(), queryFn: () => api<TeamStatus>('/api/team-status'), staleTime: 30_000 });

export interface NotesBundle {
  notices: NoticesResponse['items'];
  more: number;
}

export function useNotes() {
  const { data: projects } = useProjects();
  return useQuery({
    queryKey: keys.notifications(),
    queryFn: async (): Promise<NotesBundle> => {
      const result = await api<NoticesResponse>('/api/notifications?status=pending&limit=50&order=desc');
      return {
        notices: result.items,
        more: result.hasMore ? Math.max(0, (result.total || 0) - result.items.length) : 0,
      };
    },
    enabled: !!projects,
    staleTime: 30_000,
  });
}

function useTodoNotes(enabled: boolean, reviewer: boolean, human: boolean) {
  const account = useQuery({
    queryKey: keys.accountNotices(),
    queryFn: async () => {
      const { items } = await api<{ items: AccountNotice[] }>('/api/me/notices');
      // 加入申請在「你負責的專案」處理，這則通知不再列、直接標已讀。
      const joinNotes = items.filter(n => n.kind === 'join_request');
      if (joinNotes.length)
        api('/api/me/notices/read', { method: 'POST', body: { ids: joinNotes.map(n => n.id) } }).catch(
          () => {},
        );
      return items.filter(n => n.kind !== 'join_request');
    },
    enabled,
    staleTime: 30_000,
  });
  const joins = useTodoList<JoinRequest>(keys.notifications(), '/api/join-requests', enabled && reviewer);
  const skills = useTodoList<SkillReview>(keys.notifications(), '/api/skills', enabled && reviewer);
  const reviews = useTodoList<CodeReviewAsk>(keys.notifications(), '/api/reviews/mine', enabled && human);
  return { account, joins, skills, reviews };
}

function useTodoList<T>(prefix: readonly string[], path: string, enabled: boolean) {
  return useQuery({
    queryKey: [...prefix, path],
    queryFn: async () => (await api<{ items?: T[] }>(path)).items ?? [],
    enabled,
    staleTime: 30_000,
  });
}

/** 流程新版待辦只有在「要你處理」發查詢，其他畫面沿用快取。 */
function useFlowTodo(enabled: boolean) {
  const qa = useTodoList<FlowTodoItem>(keys.team(), '/api/flow-qa', enabled);
  const late = useTodoList<FlowTodoItem>(keys.team(), '/api/flow-v2/overdue', enabled);
  const delegated = useTodoList<FlowTodoItem>(keys.team(), '/api/flow-v2/delegated', enabled);
  const data: FlowTodo = { qa: qa.data ?? [], late: late.data ?? [], delegated: delegated.data ?? [] };
  return { data, qa, late, delegated };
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
  createdAt: string;
}
interface SourceQuery {
  data: unknown;
  isError: boolean;
  isPending: boolean;
  refetch: () => Promise<unknown>;
}

function todoSource(label: string, query: SourceQuery, available = query.data !== undefined) {
  return { label, failed: query.isError, pending: query.isPending, available, retry: query.refetch };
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
    source: todoSource(L('建案申請', 'Project requests'), q),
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
export function useTodo(me: Me, loadFlow = false) {
  const projects = useMyProjects(me);
  const projectsQuery = useProjects();
  const list = projectsQuery.data;
  const reviewer =
    isAdminOf(list, me.participantId) ||
    Object.values(list?.leaders ?? {}).some(leaders => leaders.includes(me.participantId));
  const human = me.memberType === 'human';
  const cards = useCardsCache(me.boardLimit || 200);
  const suggestions = useSuggestions();
  const team = useTeamStatus();
  const noticeQuery = useNotes();
  const { account, joins, skills, reviews } = useTodoNotes(!!list, reviewer, human);
  const flow = useFlowTodo(loadFlow);
  const answered = useAnswered();
  const policy = useCreationPolicy();
  const requests = usePendingRequests(!!policy.data?.canManage);
  const texts = useConfirmTexts(
    (team.data?.decisions ?? []).filter(d => !d.cardId && d.messageId).map(d => d.messageId),
  );
  const cardList = useMemo(() => Object.values(cards.data?.byId ?? {}), [cards.data?.byId]);
  const now = Math.max(
    cards.dataUpdatedAt,
    noticeQuery.dataUpdatedAt,
    account.dataUpdatedAt,
    joins.dataUpdatedAt,
    skills.dataUpdatedAt,
    reviews.dataUpdatedAt,
  );
  const notes = {
    notices: noticeQuery.data?.notices ?? [],
    more: noticeQuery.data?.more ?? 0,
    account: account.data ?? [],
    joins: reviewer ? (joins.data ?? []) : [],
    skillReviews: reviewer ? (skills.data ?? []).filter(x => x.canReview) : [],
    reviews: human ? (reviews.data ?? []) : [],
  };
  const sources = [
    todoSource(L('專案清單', 'Projects'), projectsQuery, false),
    todoSource(L('卡片與驗收清單', 'Cards and acceptance reviews'), cards, !!cards.data?.loaded),
    todoSource(L('收件建議', 'Intake suggestions'), suggestions),
    todoSource(L('團隊待確認', 'Team decisions'), team),
    ...(list ? [todoSource(L('待回覆通知', 'Pending notifications'), noticeQuery)] : []),
    ...(list ? [todoSource(L('帳號通知', 'Account notifications'), account)] : []),
    ...(reviewer
      ? [
          todoSource(L('加入申請', 'Join requests'), joins),
          todoSource(L('技能審查', 'Skill reviews'), skills),
        ]
      : []),
    ...(list && human ? [todoSource(L('程式碼審查', 'Code reviews'), reviews)] : []),
    ...(loadFlow
      ? [
          todoSource(L('流程問答', 'Workflow questions'), flow.qa),
          todoSource(L('逾期待辦', 'Overdue workflows'), flow.late),
          todoSource(L('代理待辦', 'Delegated workflows'), flow.delegated),
        ]
      : []),
    todoSource(L('建案權限', 'Project creation policy'), policy, false),
    ...(policy.data?.canManage ? [requests.source] : []),
  ];
  const input: TodoInput = {
    meId: me.participantId,
    isHuman: human,
    mine: projects.mine,
    cards: cardList,
    cardsLoaded: !!cards.data?.loaded,
    suggestions: suggestions.data ?? [],
    team: team.data ?? null,
    notices: notes.notices,
    joins: notes.joins,
    skillReviews: notes.skillReviews,
    reviews: notes.reviews,
    flow: flow.data,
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
    notes,
    requests,
    projects,
    cards,
    ready:
      !!cards.data?.loaded && !!team.data && !!noticeQuery.data && !sources.some(source => source.pending),
    sources,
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
