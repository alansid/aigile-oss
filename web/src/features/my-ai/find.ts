// 我的 AI 的搜尋與篩選（舊版 finder）：篩選條件記在這台裝置，搜尋字不記
export interface FindFilter {
  role: string;
  proj: string;
}
interface Findable {
  name: string;
  shortCode?: string;
  role?: string;
  roleKey?: string;
  projects?: string[];
}
const KEY = 'aigile-find:myai';

export function readFilter(): FindFilter {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<FindFilter>;
    return { role: saved.role || '', proj: saved.proj || '' };
  } catch {
    return { role: '', proj: '' };
  }
}
export function saveFilter(filter: FindFilter) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ kind: '', ...filter }));
  } catch {
    // 存不了就只在這次有效
  }
}
export const findRoles = (list: Findable[]) =>
  [...new Set(list.map(a => a.role ?? '').filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-Hant'));

/** 只套用畫面上看得到的條件：下拉沒顯示、角色不在選項裡，記住的值不生效也不刪 */
export const liveFilter = (f: FindFilter, roles: string[], projects: string[] | null): FindFilter => ({
  role: roles.includes(f.role) ? f.role : '',
  proj: projects?.includes(f.proj) ? f.proj : '',
});
export function matches(a: Findable, query: string, f: FindFilter) {
  const q = query.trim().toLowerCase();
  const hit = !q || [a.name, a.shortCode, a.role, a.roleKey].some(v => (v ?? '').toLowerCase().includes(q));
  return hit && (!f.role || a.role === f.role) && (!f.proj || !!a.projects?.includes(f.proj));
}
