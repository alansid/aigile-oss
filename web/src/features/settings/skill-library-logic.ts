// 技能庫的純函式（舊版 skDefaultPj、skTplRank、skTplUsed、skTplShort）
import type { SkillItem, SkillTemplateItem, SkillsLibraryResponse } from './types.ts';

type Project = SkillsLibraryResponse['projects'][number];

/** 沒指定時用最近去過的專案，都沒有就第一個 */
export function defaultSkillProject(
  projects: { id: string }[],
  visited: { id: string; visitedAt?: string }[],
): string {
  const recent = visited
    .filter(p => p.visitedAt && projects.some(x => x.id === p.id))
    .sort((a, b) => Date.parse(b.visitedAt!) - Date.parse(a.visitedAt!));
  return recent[0]?.id ?? projects[0]?.id ?? '';
}

/** 推薦順序：專案裡有對應角色的 AI 的範本先放 2 個，接著每個專案都適用的，其餘照原本順序 */
export function rankTemplates(templates: SkillTemplateItem[], project: Project | undefined) {
  const have = new Set((project?.ais ?? []).map(a => a.roleKey));
  const hit = templates.filter(x => x.roles?.some(r => have.has(r)));
  const all = templates.filter(x => !x.roles?.length);
  return [...new Set([...hit.slice(0, 2), ...all, ...hit, ...templates])];
}

/** 這個專案套用過這個範本的技能（上架中或待核准） */
export const templateUsed = (items: SkillItem[], projectId: string, name: string) =>
  items.find(
    s => s.project === projectId && s.template?.name === name && ['published', 'pending'].includes(s.status),
  );

/** 列表只放第一句 */
export const templateShort = (x: SkillTemplateItem) =>
  (x.description || '').replace(/(。|\.\s).*$/s, '$1').trim();

export const matchesTemplate = (x: SkillTemplateItem, query: string) =>
  `${x.title} ${x.description} ${x.name}`.toLowerCase().includes(query);
