// 這裡能不能私訊、有哪幾隻 AI、各幾則未讀（舊版 dmEntry／dmVisible／myAisHere／dmUnread）
import { useParticipants, useProjects } from '../../shared/api/queries';
import type { Me, Participant } from '../../shared/api/types';
import { useMyProjects } from '../../shared/permissions/projects';
import { isReadOnly } from '../../shared/permissions/members';
import { useNotes } from '../../shared/todo';
import { myAisIn, type DmParticipant } from './dm-logic';

export function useDmEntry(me: Me, view: string) {
  const projects = useMyProjects(me);
  const list = useProjects().data;
  const participants = useParticipants().data as DmParticipant[] | undefined;
  const people = participants ?? [];
  const notices = useNotes(me).data?.notices;

  const human = me.memberType === 'human';
  const inProject = projects.mine.includes(view);
  const person: Participant = people.find(p => p.participantId === me.participantId) ?? me;
  const readOnly = (project: string) => isReadOnly(list?.readOnly, person, project);
  const hereAis = inProject ? myAisIn(people, me.participantId, view) : [];
  const entry = human && inProject && hereAis.length > 0 && !readOnly(view);
  const dmOn = (project: string) => !!projects.all.find(p => p.id === project)?.dm?.on;
  /** 專案有開放私訊 */
  const visible = human && inProject && dmOn(view);
  const ais = entry && visible ? hereAis : [];

  const mine = new Set(ais.map(a => a.participantId));
  const unread = new Map<string, number>();
  const noteIds: string[] = [];
  for (const n of notices ?? []) {
    if (!n.dm) continue;
    noteIds.push(n.notificationId);
    unread.set(n.sender.participantId, (unread.get(n.sender.participantId) ?? 0) + 1);
  }
  const total = [...unread].reduce((sum, [id, n]) => sum + (mine.has(id) ? n : 0), 0);

  return {
    ready: !!list && !!participants,
    human,
    inProject,
    projects,
    list,
    people,
    hereAis,
    entry,
    visible,
    ais,
    unread,
    total,
    noteIds: noteIds.join(),
    dmOn,
    readOnly,
  };
}
export type DmEntry = ReturnType<typeof useDmEntry>;

/** 不能私訊的原因（手機上方列的入口每頁都在） */
export function dmWhyNot(dm: DmEntry) {
  if (!dm.inProject) return '私訊在專案裡：先進入一個專案';
  if (dm.hereAis.length && !dm.entry) return '你在這個專案是唯讀，沒有私訊';
  return '這個專案還沒有你的 AI，私訊不了';
}
