// 新增／編輯 AI 表單的規則（舊版 openAiForm）
export const COMMON_ROLES = ['PO', 'SM', 'BA', 'UX', 'PG', 'QA', 'TRY', 'custom'];
export const FIELD_KEYS = ['duties', 'style', 'autonomy', 'mustConfirm', 'handoff'] as const;
export type FieldKey = (typeof FIELD_KEYS)[number];

export interface RoleDef extends Partial<Record<FieldKey, string>> {
  key: string;
  option: string;
  role: string;
  suffix?: string;
  projects?: string[];
  resident?: boolean;
  /** 本專案角色屬於哪個專案 */
  project?: string;
  status?: string;
  en?: Partial<RoleDef>;
}
export type FormValues = Record<'role' | 'name' | FieldKey, string>;

/** 「主人名字的 XX」；整個不超過 40 字 */
export function autoAiName(role: RoleDef | undefined, owner: string, en: boolean) {
  const suffix = (en ? '-' : '的') + (role?.suffix || 'AI');
  const who = en && owner === '管理員' ? 'Admin' : owner;
  return who.slice(0, 40 - suffix.length) + suffix;
}

/** 專案自訂角色轉成範本選項；停用的只在這隻 AI 正在用時列出 */
export function projectRole(def: RoleDef & { key: string }, project: string, en: boolean): RoleDef {
  return {
    ...def,
    option: `${def.key}：${def.role}${def.status === 'disabled' ? '（已停用）' : ''}`,
    suffix: en ? `${def.key}-AI` : `${def.role}助手`,
    project,
    projects: [project],
  };
}

/** 套範本：角色名＋六題；keepName 時名稱不動 */
export function fillFrom(
  source: Partial<RoleDef> & { name?: string },
  values: FormValues,
  keepName: boolean,
): FormValues {
  const next = { ...values, role: source.role ?? '' };
  if (!keepName) next.name = source.name ?? '';
  for (const key of FIELD_KEYS) next[key] = source[key] ?? '';
  return next;
}

/** 伺服器錯誤是哪一欄的：用中文原文對（英文介面 message 已翻過） */
export function errorField(
  raw: string,
  code: string | undefined,
  labels: { key: string; label: string }[],
): string {
  if (code === 'NAME_TAKEN' || /^名稱|是保留字/.test(raw)) return 'name';
  if (code === 'OWNER_NOT_IN_PROJECT' || /所屬專案/.test(raw)) return 'proj';
  if (/角色顯示名稱/.test(raw)) return 'role';
  if (/roleKey/.test(raw)) return 'roleKey';
  return labels.find(f => raw.includes(`「${f.label}」`))?.key ?? '';
}

/** 編輯後的專案：勾的＋自己不在、原本就有的；沒變回 null */
export function nextProjects(before: string[], picked: string[], mine: string[]) {
  const next = [...picked, ...before.filter(p => !mine.includes(p))];
  return { next, changed: [...next].sort().join() !== [...before].sort().join() };
}
