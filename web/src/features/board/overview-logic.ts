// 專案首頁的純邏輯（舊版 overviewDays、teamSummary 裡概觀用得到的部分）
import { ageDays, partitionTeamMembers, teamRank, type TeamLike } from '../../shared/team/logic.ts';

export interface OverviewMember extends TeamLike {
  participantId: string;
  memberType: string;
  status?: {
    state?: string;
    cardId?: string | null;
    messageId?: string | null;
    title?: string | null;
    at?: string | null;
  } | null;
}
export interface Unanswered {
  messageId: string;
  participantId: string;
  since: string;
}

export type TeamAlert =
  | { kind: 'blocked' | 'stale'; member: OverviewMember }
  | { kind: 'unread'; member: OverviewMember; count: number; since: string; messageId: string };

/** 最近 7 天每天 0 點（看的人的時區），由舊到新 */
export function overviewDays(now = new Date()) {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - 6 + i);
    return d;
  });
}

export function teamSummary(members: OverviewMember[], unanswered: Unanswered[], now = Date.now()) {
  const { active } = partitionTeamMembers(members, now);
  const totals = [2, 0, 1, 3]
    .map(rank => ({ rank, count: active.filter(m => teamRank(m, now) === rank).length }))
    .filter(x => x.count);
  const alerts: TeamAlert[] = [];
  for (const m of active)
    if (teamRank(m, now) === 0 && ageDays(m.status?.at, now) <= 7)
      alerts.push({ kind: 'blocked', member: m });
  for (const member of active) {
    const unread = unanswered
      .filter(x => x.participantId === member.participantId)
      .sort((a, b) => a.since.localeCompare(b.since));
    const first = unread[0];
    if (first)
      alerts.push({
        kind: 'unread',
        member,
        count: unread.length,
        since: first.since,
        messageId: first.messageId,
      });
  }
  for (const m of active)
    if (m.stale && ageDays(m.lastSeenAt, now) <= 7) alerts.push({ kind: 'stale', member: m });
  return { totals, alerts };
}
