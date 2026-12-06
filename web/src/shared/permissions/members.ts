// 管理員看得到、管得了所有專案，但在沒有專案角色的專案不算成員（舊版 memberIn／ghostAdmin）
import type { Participant } from '../api/types';

export function memberIn(p: Participant, projectId: string, adminId: string | null | undefined) {
  const ghost = p.memberType === 'human' && p.participantId === adminId && !p.projectRoles?.[projectId];
  return !!p.projects?.includes(projectId) && !ghost;
}

/** 唯讀：人類看名單，AI 跟著主人（舊版 roOf） */
export function isReadOnly(
  readOnly: Record<string, string[]> | undefined,
  person: Pick<Participant, 'participantId' | 'memberType' | 'ownerParticipantId'> | undefined,
  projectId: string,
) {
  const human = person?.memberType === 'ai' ? person.ownerParticipantId : person?.participantId;
  return !!human && !!readOnly?.[projectId]?.includes(human);
}
