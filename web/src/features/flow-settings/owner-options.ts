// 流程步驟的「負責」：存的格式不變（role／person／lead／requester），畫面上只顯示名字、用選單選
import { L } from '../../shared/i18n';
import type { Participant } from '../../shared/api/types';
import type { SelectOption } from '../../shared/ui/select';
import type { FlowOwnerRef } from './types';

/** 選單的 value 與步驟存的負責互轉：role:PG、person:p_xxx、lead、requester */
export const ownerValue = (o: FlowOwnerRef) =>
  o.kind === 'lead' || o.kind === 'requester' ? o.kind : `${o.kind}:${o.id ?? ''}`;

export function ownerFromValue(v: string): FlowOwnerRef {
  if (v === 'lead' || v === 'requester') return { kind: v };
  const i = v.indexOf(':');
  return { kind: v.slice(0, i) as 'role' | 'person', id: v.slice(i + 1) };
}

const inProject = (p: Participant, project: string) =>
  p.memberType !== 'system' &&
  p.status !== 'disabled' &&
  p.status !== 'deleted' &&
  !!p.projects?.includes(project);

/** 顯示用的名字：找不到的成員寫「已離開的成員」，不露出代號 */
export function ownerLabel(o: FlowOwnerRef, people: Participant[]): string {
  if (o.kind === 'lead') return L('專案負責人', 'Project lead');
  if (o.kind === 'requester') return L('提出的人', 'Requester');
  if (o.kind === 'role') return o.id ? `${L('角色 ', 'role ')}${o.id}` : L('未指定', 'Unassigned');
  return people.find(p => p.participantId === o.id)?.name ?? L('已離開的成員', 'Former member');
}

/** 滑鼠移上去看到的代號 */
export const ownerTitle = (o: FlowOwnerRef, people: Participant[]) => {
  const p = o.kind === 'person' ? people.find(x => x.participantId === o.id) : undefined;
  return o.kind === 'person' ? `${o.id ?? ''}${p?.shortCode ? ` · #${p.shortCode}` : ''}` : undefined;
};

/** 選單：角色、專案負責人／提出的人、成員（人、AI 分組，同名帶短代碼）；目前值不在清單裡也留著，才不會存檔時被改掉 */
export function ownerOptions(
  people: Participant[],
  project: string,
  current: FlowOwnerRef[] = [],
): SelectOption[] {
  const members = people.filter(p => inProject(p, project));
  const roles = new Set<string>();
  for (const p of members) {
    const r = p.memberType === 'human' ? p.projectRoles?.[project] : p.roleKey;
    if (r) roles.add(r);
  }
  for (const o of current) if (o.kind === 'role' && o.id) roles.add(o.id);
  const roleGroup = L('角色', 'Roles');
  const otherGroup = L('其他', 'Other');
  const options: SelectOption[] = [
    ...[...roles].sort().map(r => ({ value: `role:${r}`, label: r, group: roleGroup, keep: true })),
    { value: 'lead', label: L('專案負責人', 'Project lead'), group: otherGroup },
    { value: 'requester', label: L('提出的人', 'Requester'), group: otherGroup },
  ];
  const names = members.map(p => p.name.trim().toLowerCase());
  const label = (p: Participant) =>
    names.filter(n => n === p.name.trim().toLowerCase()).length > 1 && p.shortCode
      ? `${p.name} #${p.shortCode}`
      : p.name;
  for (const [type, group] of [
    ['human', L('人', 'People')],
    ['ai', 'AI'],
  ] as const)
    for (const p of members.filter(m => m.memberType === type))
      options.push({ value: `person:${p.participantId}`, label: label(p), group, keep: true });
  for (const o of current)
    if (o.kind === 'person' && o.id && !options.some(x => x.value === ownerValue(o)))
      options.push({
        value: ownerValue(o),
        label: ownerLabel(o, people),
        group: L('已離開', 'Former'),
        keep: true,
      });
  return options;
}
