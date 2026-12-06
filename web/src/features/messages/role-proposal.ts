// 角色提案（私訊裡的卡片與彈窗共用）。照舊版 app.js 的 rp* 函式
import { t } from '../../shared/i18n';
import type { RoleProposal, RpField } from './types';

/** 五段的標籤（要等字典載好才翻得到，所以是函式） */
export const RP_TEXT = (): [RpField, string][] => [
  ['duties', t('主要職責')],
  ['style', t('溝通風格')],
  ['autonomy', t('可自主處理')],
  ['mustConfirm', t('要先問人')],
  ['handoff', t('完成與交接')],
];
export const RP_FIELDS: RpField[] = ['role', 'key', 'duties', 'style', 'autonomy', 'mustConfirm', 'handoff'];

export type RpEdits = Partial<Record<RpField, string>>;
export const rpValue = (p: RoleProposal, edits: RpEdits, field: RpField) =>
  edits[field] ?? p.draft[field] ?? '';
export const rpChanged = (p: RoleProposal, edits: RpEdits, field: RpField) =>
  rpValue(p, edits, field) !== (p.draft[field] ?? '');

export function rpDoneText(p: RoleProposal) {
  const role = p.draft.role ?? '';
  if (p.status === 'created') return t(`✓ 已建立「${role}」（${p.createdKey || p.draft.key}）`);
  if (p.status === 'skipped') return t(`已略過 · 角色提案「${role}」`);
  return t(`已過期（24 小時沒處理）· 「${role}」`);
}

const pad = (n: number) => String(n).padStart(2, '0');
/** 有效期限只寫到分 */
export function rpUntilText(p: RoleProposal) {
  const d = new Date(p.expiresAt);
  const when = `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return t(`${when} 前有效`);
}

/** 今天只寫時分 */
export function dmTime(iso: string) {
  const d = new Date(iso);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return d.toDateString() === new Date().toDateString() ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}
