// 首頁純函式：專案排序分組、「要你處理」分組、我負責的卡分組
import { cardColumn } from '../../shared/cards/logic.ts';
import type { Card } from '../../shared/cards/types.ts';
import type { TodoItem } from '../../shared/todo/types.ts';

export const greeting = (hour: number) =>
  hour >= 5 && hour < 11 ? '早安' : hour >= 11 && hour < 18 ? '午安' : '晚安';

export interface HubProject {
  id: string;
  name: string;
  description?: string;
  starred?: boolean;
  visitedAt?: string;
}
/** 超過 6 個時分兩組：加星號和最近去過（最多 6）、其他（依名稱） */
export function orderProjects(projects: HubProject[]) {
  const ordered = [...projects].sort(
    (a, b) =>
      Number(!!b.starred) - Number(!!a.starred) ||
      (b.visitedAt || '').localeCompare(a.visitedAt || '') ||
      a.name.localeCompare(b.name),
  );
  const recent = ordered.filter(p => p.starred || p.visitedAt).slice(0, 6);
  const rest = ordered.filter(p => !recent.includes(p)).sort((a, b) => a.name.localeCompare(b.name));
  return { ordered, recent, rest };
}

const KIND_GROUP: Partial<Record<TodoItem['kind'], string>> = {
  決策: '要你決定',
  需確認: '要你決定',
  回覆: '要你回覆',
  驗收: '等你驗收',
};
/** 一列一件；同一專案的驗收合成一列（陣列） */
export type NeedRow = TodoItem | TodoItem[];

export function needGroups(
  items: TodoItem[],
  by: 'type' | 'project',
  projectName: (p: string | null) => string,
) {
  const groups = new Map<string, NeedRow[]>();
  const accepts = new Map<string, TodoItem[]>();
  for (const item of items) {
    const label = by === 'project' ? projectName(item.p) : (KIND_GROUP[item.kind] ?? '其他');
    if (!groups.has(label)) groups.set(label, []);
    if (item.kind !== '驗收') {
      groups.get(label)!.push(item);
      continue;
    }
    const key = item.p || 'cross';
    if (!accepts.has(key)) {
      const batch: TodoItem[] = [];
      accepts.set(key, batch);
      groups.get(label)!.push(batch);
    }
    accepts.get(key)!.push(item);
  }
  const labels =
    by === 'project'
      ? [...groups.keys()]
      : ['要你決定', '要你回覆', '等你驗收', '其他'].filter(k => groups.has(k));
  return labels.map(label => ({ label, rows: groups.get(label)!, count: groups.get(label)!.flat().length }));
}

export function myCardGroups(mine: Card[], done: boolean, ageDays: (iso?: string | null) => number) {
  const list = mine.filter(c =>
    done
      ? cardColumn(c) === '已完成' && ageDays(c.done?.at) <= 14
      : !['已完成', '取消', '已取消'].includes(cardColumn(c)),
  );
  const groups: [string, Card[]][] = done
    ? [['最近完成', list]]
    : [
        ['卡住', list.filter(c => c.status === '受阻')],
        ['等確認', list.filter(c => cardColumn(c) === '待確認')],
        ['進行中', list.filter(c => c.status === '進行中')],
        ['還沒開始', list.filter(c => ['待整理', '待處理'].includes(c.status))],
      ];
  return { list, groups: groups.filter(([, l]) => l.length) };
}
