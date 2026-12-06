// 篩選的文字與瀏覽器裡存的那一份（舊版 timeLabel／activeFilters／loadWorkFlt）
import { COLUMNS, parseYmd, WORK_TYPES, type WorkFilters } from './logic.ts';

export const TIME_OPTIONS: [string, string][] = [
  ['', '全部'],
  ['today', '今天有動'],
  ['3d', '最近 3 天'],
  ['7d', '最近 7 天'],
  ['stale3d', '超過 3 天沒動'],
  ['custom', '自訂日期'],
];

const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface Words {
  t: (key: string) => string;
  L: (zh: string, en: string) => string;
}

export function shortYmd(ymd: string, { L }: Words) {
  const [, m = 1, d = 1] = ymd.split('-').map(Number);
  return L(`${m}/${d}`, `${EN_MONTHS[m - 1]} ${d}`);
}

export function timeLabel(f: Pick<WorkFilters, 'time' | 'dateFrom' | 'dateTo'>, words: Words) {
  const { t, L } = words;
  if (f.time === 'today') return t('今天');
  if (f.time === '3d') return t('最近 3 天');
  if (f.time === '7d') return t('最近 7 天');
  if (f.time === 'stale3d') return t('超過 3 天沒動');
  if (f.time !== 'custom') return L('全部', 'All time');
  const from = parseYmd(f.dateFrom);
  const to = parseYmd(f.dateTo);
  if (from && to && from !== to) {
    const [a, b] = [shortYmd(from, words), shortYmd(to, words)];
    return L(`${a}～${b}`, `${a} – ${b}`);
  }
  return from || to ? shortYmd((from || to)!, words) : L('自訂日期', 'Custom range');
}

export type ChipKey = 'q' | 'parent' | 'owner' | 'status' | 'type' | 'time';
export interface Chip {
  key: ChipKey;
  /** 欄名 [中, 英] */
  name: [string, string];
  value: string;
  /** 這一欄算幾個條件 */
  count: number;
}

const joined = (list: string[]) =>
  list.slice(0, 3).join('、') + (list.length > 3 ? ` +${list.length - 3}` : '');

export function activeChips(
  f: WorkFilters,
  names: Record<'owner' | 'status' | 'type', (value: string) => string>,
  words: Words,
): Chip[] {
  const { t, L } = words;
  const chips: Chip[] = [];
  const add = (key: ChipKey, zh: string, en: string, value: string, count = 1) =>
    chips.push({ key, name: [zh, en], value, count });
  if (f.q.trim()) add('q', '搜尋', t('搜尋'), f.q.trim());
  if (f.parent) add('parent', L('母卡', 'Parent'), 'Parent', f.parent);
  if (f.owners.length)
    add('owner', L('負責人', 'Assignee'), 'Assignee', joined(f.owners.map(names.owner)), f.owners.length);
  if (f.sts.length)
    add('status', L('狀態', 'Status'), 'Status', joined(f.sts.map(names.status)), f.sts.length);
  if (f.types.length) add('type', '類型', t('類型'), joined(f.types.map(names.type)), f.types.length);
  if (f.time && (f.time !== 'custom' || parseYmd(f.dateFrom) || parseYmd(f.dateTo)))
    add('time', '時間', t('時間'), timeLabel(f, words));
  return chips;
}

const CLEARED: Record<ChipKey, Partial<WorkFilters>> = {
  q: { q: '' },
  parent: { parent: '' },
  owner: { owners: [] },
  status: { sts: [] },
  type: { types: [] },
  time: { time: '', dateFrom: '', dateTo: '' },
};
/** 拿掉一個標籤要改的欄位 */
export const clearedBy = (key: ChipKey) => CLEARED[key];

export type SavedFilters = Pick<WorkFilters, 'owners' | 'types' | 'sts' | 'time' | 'dateFrom' | 'dateTo'>;

function parseAll(raw: string | null): Record<string, Partial<Record<keyof SavedFilters, unknown>>> {
  try {
    return JSON.parse(raw || '{}') || {};
  } catch {
    return {};
  }
}

/** 讀這個專案存的篩選；以前存的欄與類型換成新的 */
export function readSaved(raw: string | null, project: string): SavedFilters {
  const v = parseAll(raw)[project] ?? {};
  const list = (x: unknown, rename: Record<string, string>, ok: (s: string) => boolean) => {
    if (!Array.isArray(x)) return [];
    const strings = x.filter((y): y is string => typeof y === 'string');
    return [...new Set(strings.map(y => rename[y] ?? y))].filter(ok);
  };
  const date = (x: unknown) => parseYmd(typeof x === 'string' ? x : '') || '';
  return {
    owners: list(v.owners, {}, () => true),
    types: list(v.types, { 阻塞: '工作' }, s => WORK_TYPES.includes(s)),
    sts: list(v.sts, { 待整理: '待處理' }, s => COLUMNS.includes(s)),
    time: TIME_OPTIONS.find(([value]) => value === v.time)?.[0] ?? '',
    dateFrom: date(v.dateFrom),
    dateTo: date(v.dateTo),
  };
}

/** 存回去；這個專案沒有任何篩選就拿掉 */
export function writeSaved(raw: string | null, project: string, f: SavedFilters) {
  const all = parseAll(raw);
  const { owners, types, sts, time, dateFrom, dateTo } = f;
  if (owners.length || types.length || sts.length || time)
    all[project] = { owners, types, sts, time, dateFrom, dateTo };
  else delete all[project];
  return JSON.stringify(all);
}
