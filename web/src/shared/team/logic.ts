// 團隊成員的狀態排序與在用／沒在用分組（團隊頁與專案首頁共用）
export interface TeamLike {
  name: string;
  isOnline?: boolean;
  standby?: boolean;
  stale?: boolean;
  disabled?: boolean;
  tokenExpired?: boolean;
  lastSeenAt?: string | null;
  createdAt?: string | null;
  status?: { state?: string; cardId?: string | null; at?: string | null } | null;
}

const DAY_MS = 86_400_000;

export function ageDays(iso: string | null | undefined, now = Date.now()): number {
  if (!iso) return Infinity;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? (now - t) / DAY_MS : Infinity;
}

/** 0: 卡住、1: 等人決定、2: 在做、3: 可能斷線、4: 待命、5: 離線 */
export function teamRank(member: TeamLike, now = Date.now()): number {
  if (member.status?.state === 'blocked') return 0;
  if (member.status?.state === 'waiting') return 1;
  if (
    member.status?.state === 'working' &&
    (member.status.cardId || ageDays(member.status.at, now) <= 2 / 24)
  ) {
    return 2;
  }
  if (member.stale) return 3;
  return member.isOnline || member.standby ? 4 : 5;
}

export function partitionTeamMembers<T extends TeamLike>(
  members: T[],
  now = Date.now(),
): { active: T[]; inactive: T[] } {
  const active: T[] = [];
  const inactive: T[] = [];
  for (const m of members) {
    if (m.disabled || m.tokenExpired || ageDays(m.lastSeenAt || m.createdAt, now) >= 14) {
      inactive.push(m);
    } else {
      active.push(m);
    }
  }
  active.sort((a, b) => teamRank(a, now) - teamRank(b, now) || a.name.localeCompare(b.name));
  inactive.sort((a, b) => a.name.localeCompare(b.name));
  return { active, inactive };
}
