// 私訊面板的純規則（舊版 myAisHere／dmSorted／aiNowOf）
import type { Participant } from '../../shared/api/types';
import type { DmSummaryItem } from './types';

export type DmParticipant = Participant & {
  ownerParticipantId?: string;
  projects?: string[];
  status?: string;
};

export const isMyAi = (p: DmParticipant | undefined, meId: string) =>
  !!p && p.memberType === 'ai' && p.ownerParticipantId === meId;

export const myAisIn = (people: DmParticipant[], meId: string, project: string) =>
  people.filter(p => isMyAi(p, meId) && p.status !== 'disabled' && (p.projects ?? []).includes(project));

/** 有對話的（含未讀）最多 3 個放上面，其他收起來；都沒有就取前 3 個 */
export function splitDmList<T extends { participantId: string }>(
  ais: T[],
  summaries: ReadonlyMap<string, DmSummaryItem>,
  unread: ReadonlyMap<string, number>,
) {
  const at = (a: T) => String(summaries.get(a.participantId)?.createdAt ?? '');
  const sorted = [...ais].sort((a, b) => at(b).localeCompare(at(a)));
  let top = sorted.filter(a => summaries.has(a.participantId) || unread.get(a.participantId)).slice(0, 3);
  if (!top.length) top = sorted.slice(0, 3);
  return { top, rest: sorted.filter(a => !top.includes(a)) };
}

/** 同名兩位以上才在名字後面加短代碼 */
export function dupNames(people: { name: string }[]) {
  const seen = new Map<string, number>();
  for (const p of people) {
    const key = p.name.trim().toLowerCase();
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  return new Set([...seen].filter(([, n]) => n >= 2).map(([k]) => k));
}

export interface AiMember {
  tokenExpired?: boolean;
  lastSeenAt?: string | null;
  isOnline?: boolean;
  standby?: boolean;
  status?: {
    state?: string;
    source?: string;
    cardId?: string | null;
    title?: string;
    at?: string | null;
  } | null;
}
export interface WorkCard {
  cardId: string;
  status: string;
  project?: string;
  updatedAt?: string;
  owner?: { participantId?: string } | null;
}
const WORK_FRESH_MS = 2 * 3600_000;

/** 這隻 AI 現在在做哪張卡／待命／離線 */
export function aiNow(
  member: AiMember | undefined,
  aiId: string,
  project: string,
  cards: ReadonlyMap<string, WorkCard>,
  refsIn: (text: string) => string[],
  now = Date.now(),
): { kind: 'work' | 'idle' | 'off'; cardId?: string } {
  if (!member || member.tokenExpired || !member.lastSeenAt) return { kind: 'off' };
  const doing = [...cards.values()]
    .filter(c => c.owner?.participantId === aiId && c.status === '進行中' && c.project === project)
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
  if (doing) return { kind: 'work', cardId: doing.cardId };
  const s = member.status;
  if (s?.state === 'working' && s.source !== 'card' && now - Date.parse(s.at ?? '') < WORK_FRESH_MS) {
    const cardId = s.cardId || refsIn(s.title ?? '')[0];
    const card = cardId ? cards.get(cardId) : undefined;
    // 掛的卡已結案或沒載到就不算在做
    if (!cardId || (card && card.status !== '已完成' && card.status !== '已封存'))
      return { kind: 'work', cardId };
  }
  return member.standby || member.isOnline ? { kind: 'idle' } : { kind: 'off' };
}
