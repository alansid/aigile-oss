// 設定乙純函式：團隊狀態排序與活躍／停用分組、技能篩選、邀請與配對倒數格式化
import type { SkillItem, TeamMemberStatus, UnansweredMention } from './types.ts';

import { ageDays, partitionTeamMembers, teamRank } from '../../shared/team/logic.ts';

export { ageDays, partitionTeamMembers, teamRank };

export type TeamAlert =
  | { kind: 'blocked'; member: TeamMemberStatus }
  | { kind: 'unread'; member: TeamMemberStatus; count: number; since: string; messageId: string }
  | { kind: 'stale'; member: TeamMemberStatus };

/** 「需要注意」：伺服器沒有現成欄位，照舊版 teamSummary 由畫面算（卡住 → 沒看的 @ → 可能斷線） */
export function teamAlerts(
  active: TeamMemberStatus[],
  unanswered: UnansweredMention[],
  now = Date.now(),
): TeamAlert[] {
  const blocked: TeamAlert[] = active
    .filter(m => teamRank(m, now) === 0 && ageDays(m.status?.at, now) <= 7)
    .map(member => ({ kind: 'blocked', member }));
  const unread = active.flatMap((member): TeamAlert[] => {
    const mine = unanswered
      .filter(x => x.participantId === member.participantId)
      .sort((a, b) => a.since.localeCompare(b.since));
    const first = mine[0];
    if (!first) return [];
    return [{ kind: 'unread', member, count: mine.length, since: first.since, messageId: first.messageId }];
  });
  const stale: TeamAlert[] = active
    .filter(m => m.stale && ageDays(m.lastSeenAt, now) <= 7)
    .map(member => ({ kind: 'stale', member }));
  return [...blocked, ...unread, ...stale];
}

export function filterSkills(items: SkillItem[], projectId: string, query: string): SkillItem[] {
  const q = query.trim().toLowerCase();
  return items.filter(
    s =>
      s.status !== 'removed' &&
      (!projectId || s.project === projectId) &&
      (!q || `${s.name} ${s.description}`.toLowerCase().includes(q)),
  );
}

/** 帳號密碼的格式檢查（舊版 credError）；password＝null 表示不改密碼 */
export function credentialError(
  username: string,
  password: string | null,
  again: string,
): 'username' | 'short' | 'mismatch' | null {
  if (!/^[a-z0-9._-]{4,30}$/i.test(username)) return 'username';
  if (password === null) return null;
  if (password.length < 8) return 'short';
  return password === again ? null : 'mismatch';
}

export function formatCountdownMmSs(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
