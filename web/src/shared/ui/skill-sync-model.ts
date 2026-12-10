// 技能同步清單的資料與判斷（舊版 openSkillSync）
export interface SyncSkill {
  skillId: string;
  project: string;
  name: string;
  version: number;
  state: 'latest' | 'new' | 'fix';
  why?: string;
  hasScripts?: boolean;
  scripts?: number;
  allowed?: boolean;
}
export interface SyncState {
  state: string;
  scope?: string | null;
  requestedAt?: string | null;
  lastLine?: string;
  warn?: string;
  busyIn?: string | null;
}
export interface SyncAi {
  aiId: string;
  name: string;
  projects?: string[];
  skills: SyncSkill[];
  removedItems?: { project: string; name: string }[];
  removed?: string[];
  needs: boolean;
  tokenExpired?: boolean;
  sync: SyncState;
}

export const PENDING = ['waiting', 'running', 'offline'];
export const ENDED = ['done', 'failed', 'idle'];
/** 叫醒過還在等的、Token 過期的、正在同步別的專案的，都不算「要同步」 */
export const needsSync = (a: SyncAi) =>
  a.needs && !a.tokenExpired && !a.sync.busyIn && ![...PENDING, 'noreply'].includes(a.sync.state);

/** 一隻 AI 在某個專案的那一段；上次叫醒只同步了別的專案時，這一段不顯示那次的進度 */
export function inProject(a: SyncAi, project: string): SyncAi {
  const skills = a.skills.filter(s => s.project === project);
  const removed = (a.removedItems ?? []).filter(r => r.project === project).map(r => r.name);
  const other = !!a.sync.scope && a.sync.scope !== project;
  const busyIn = ['waiting', 'running'].includes(a.sync.state) ? a.sync.scope : null;
  const sync = other ? { ...a.sync, state: 'idle', busyIn } : a.sync;
  return { ...a, skills, removed, sync, needs: skills.some(s => s.state !== 'latest') || removed.length > 0 };
}
const touches = (a: SyncAi, project: string) =>
  (a.projects ?? []).includes(project) ||
  a.skills.some(s => s.project === project) ||
  (a.removedItems ?? []).some(r => r.project === project);

export function sections(items: SyncAi[], projects: string[]) {
  return projects
    .map(project => ({
      project,
      rows: items
        .filter(a => touches(a, project))
        .map(a => inProject(a, project))
        .filter(v => v.skills.length || v.removed?.length),
    }))
    .filter(s => s.rows.length);
}
export const unique = (list: SyncAi[]) => [...new Map(list.map(a => [a.aiId, a])).values()];
export function merge(list: SyncAi[], next: SyncAi[]) {
  const byId = new Map(next.map(a => [a.aiId, a]));
  const known = new Set(list.map(a => a.aiId));
  return [...list.map(a => byId.get(a.aiId) ?? a), ...next.filter(a => !known.has(a.aiId))];
}
