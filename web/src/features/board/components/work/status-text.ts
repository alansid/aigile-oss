// 工作總覽用的卡片文字（舊版 cardSt／waitText／dayTime／archTag）
import { NOTE_TYPE, cardColumn, type Card } from '../../../../shared/cards';
import { L, personName, t } from '../../../../shared/i18n';
import { statusName } from '../../work/context';

export function cardStatusText(c: Card) {
  if (c.type === NOTE_TYPE)
    return t(c.status === '已完成' ? '已整理' : c.status === '已封存' ? '已封存' : '收集中');
  const column = cardColumn(c);
  return c.statusName && c.statusName !== c.status && column === c.status ? c.statusName : statusName(column);
}

export function waitText(c: Card, meId: string) {
  if (!c.waitFor) return c.blocker || '';
  const who =
    c.waitFor.participantId === meId
      ? L('等你', 'Waiting on you')
      : L(`等 ${personName(c.waitFor.name)}`, `Waiting on ${personName(c.waitFor.name)}`);
  return who + (c.blocker ? L('：', ': ') + c.blocker : '');
}

const two = (n: number) => String(n).padStart(2, '0');

export function dayTime(iso: string, now = new Date()) {
  const d = new Date(iso);
  const clock = `${two(d.getHours())}:${two(d.getMinutes())}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return L('今天 ', 'Today ') + clock;
  if (d.toDateString() === yesterday.toDateString()) return L('昨天 ', 'Yesterday ') + clock;
  return `${d.getMonth() + 1}/${d.getDate()} ${clock}`;
}

export function archivedTag(c: Card) {
  const d = new Date(c.updatedAt);
  const day = `${two(d.getMonth() + 1)}/${two(d.getDate())}`;
  return t(`已封存 ${day}`);
}
