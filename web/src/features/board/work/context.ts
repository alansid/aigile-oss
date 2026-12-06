// 工作頁共用資料：卡片快取、這個專案符合篩選的卡、我能做什麼
import { createContext, useContext, useMemo } from 'react';
import { useParticipants, useProjects } from '../../../shared/api/queries';
import type { Me, Participant } from '../../../shared/api/types';
import { emptyCardsCache, useCardsCache, type Card, type ParticipantRef } from '../../../shared/cards';
import { L, personName } from '../../../shared/i18n';
import { isReadOnly } from '../../../shared/permissions/members';
import { cardTitle } from '../../../shared/todo';
import { cardWho } from './card-who';
import { STATUS_NAMES, visibleCards } from './logic';
import { useWorkState } from './store';

export const statusName = (status: string) => (STATUS_NAMES[status] ? L(...STATUS_NAMES[status]!) : status);

export function useWorkData(me: Me, project: string) {
  const query = useCardsCache(me.boardLimit || 200);
  const projects = useProjects().data;
  const people = useParticipants().data;
  const state = useWorkState();
  const cache = query.data ?? emptyCardsCache();
  const all = useMemo(() => Object.values(cache.byId), [cache.byId]);
  const shown = useMemo(() => visibleCards(all, project, state, state.showArchived), [all, project, state]);
  const byId = useMemo(() => new Map((people ?? []).map(p => [p.participantId, p])), [people]);
  const readOnly = isReadOnly(projects?.readOnly, byId.get(me.participantId) ?? me, project);

  return {
    me,
    project,
    state,
    cache,
    loaded: cache.loaded,
    all,
    shown,
    readOnly,
    people: people ?? [],
    projects: projects?.items ?? [],
    /** 卡上的人換成現在的資料（頭像、名字） */
    person: (p: ParticipantRef): Participant => byId.get(p.participantId) ?? { memberType: 'human', ...p },
    title: (c: Card) => cardTitle(c, projects?.items ?? []),
    who: (c: Card) =>
      cardWho(c, {
        meId: me.participantId,
        nameOf: p => personName(byId.get(p.participantId)?.name || p.name),
        L,
      }),
  };
}
export type WorkData = ReturnType<typeof useWorkData>;

export const WorkContext = createContext<WorkData | null>(null);
export function useWork() {
  const value = useContext(WorkContext);
  if (!value) throw new Error('WorkContext missing');
  return value;
}
