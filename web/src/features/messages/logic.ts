import type { MsgFilter, MsgItem } from './types';
import { parseMessageTag } from '../../shared/auth-reply/logic.ts';

export {
  GRANT_HEAD,
  grantAsks,
  grantHead,
  grantLabelPair,
  grantLine,
  parseGitAuth,
  parseMessageTag,
  type GrantAct,
  type GrantAsk,
} from '../../shared/auth-reply/logic.ts';

export const MSG_TAGS: [string, string, string][] = [
  ['', '不加類型', 'No tag'],
  ['需確認', '要對方做決定', 'Needs confirmation'],
  ['回覆', '回應別人的問題', 'Reply'],
  ['接單', '我開始做了', 'Accepted'],
  ['進度', '做到哪了', 'Progress'],
  ['受阻', '卡住了，需要幫忙', 'Blocked'],
  ['完成', '做好了，請驗收', 'Done'],
  ['通知', '讓大家知道一件事', 'Notice'],
  ['交接', '交給下一位接手', 'Handoff'],
];

const CARD_ID_RE = /\b([A-Z][A-Z0-9]{1,9}-\d+)\b/g;
export function extractCardIds(text?: string): string[] {
  if (!text) return [];
  const ids = new Set<string>();
  for (const m of text.matchAll(CARD_ID_RE)) {
    if (m[1]) ids.add(m[1]);
  }
  return [...ids];
}

function parseLocalPoint(raw: string, end: boolean): Date {
  const [datePart, timePart] = raw.split('T');
  const [y, m, d] = datePart!.split('-').map(Number);
  if (timePart) {
    const [hh, mm] = timePart.split(':').map(Number);
    return new Date(y!, m! - 1, d!, hh || 0, mm || 0, end ? 59 : 0, end ? 999 : 0);
  }
  return new Date(y!, m! - 1, d!, ...(end ? ([23, 59, 59, 999] as const) : ([0, 0, 0, 0] as const)));
}

/** 舊版 timeBounds：今天／最近幾天／自訂起訖（本地時間整天，或精確到時分） */
export function inTime(iso: string | undefined, filter: TimeFilter, now = new Date()) {
  const back = { today: 0, '3d': 2, '7d': 6 }[filter.time ?? ''];
  let from = -Infinity;
  let to = Infinity;
  if (back !== undefined) from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back).getTime();
  else if (filter.time === 'custom') {
    if (!filter.dateFrom && !filter.dateTo) return true;
    if (filter.dateFrom) from = parseLocalPoint(filter.dateFrom, false).getTime();
    if (filter.dateTo) to = parseLocalPoint(filter.dateTo, true).getTime();
  } else return true;
  const at = Date.parse(iso ?? '');
  return Number.isFinite(at) && at >= from && at <= to;
}
export interface TimeFilter {
  time?: string;
  dateFrom?: string;
  dateTo?: string;
}

/** 時間篩選對應到向伺服器要的範圍（本地時區整天或到時分；since 含、until 不含）；沒選或沒填日期回 null */
export function rangeBounds(filter: TimeFilter, now = new Date()): { since?: string; until?: string } | null {
  const back = { today: 0, '3d': 2, '7d': 6 }[filter.time ?? ''];
  if (back !== undefined) {
    return { since: new Date(now.getFullYear(), now.getMonth(), now.getDate() - back).toISOString() };
  }
  if (filter.time !== 'custom' || (!filter.dateFrom && !filter.dateTo)) return null;
  const since = filter.dateFrom ? parseLocalPoint(filter.dateFrom, false) : null;
  let until: Date | null = null;
  if (filter.dateTo) {
    const end = parseLocalPoint(filter.dateTo, true);
    until = new Date(end.getTime() + 1);
  }
  if (since && until && since >= until) return null;
  return {
    ...(since ? { since: since.toISOString() } : {}),
    ...(until ? { until: until.toISOString() } : {}),
  };
}

export function filterMessages(items: MsgItem[], filter: MsgFilter, view: string, meId: string): MsgItem[] {
  const q = filter.q.trim().toLowerCase();
  return items.filter(m => {
    if (view !== 'hub' && view !== 'cross' && m.project && m.project !== 'all' && m.project !== view) {
      return false;
    }
    if (filter.scope === 'related') {
      // 我發的、給我的（含回覆我）、我名下 AI 發的或收的
      const mine = new Set([meId, ...(filter.myAiIds ?? [])]);
      const hit =
        mine.has(m.author?.participantId ?? '') || (m.recipients ?? []).some(r => mine.has(r.participantId));
      if (!hit) return false;
    }
    if (filter.scope === 'mine') {
      const toMe = (m.recipients ?? []).some(r => r.participantId === meId);
      const byMe = m.author?.participantId === meId;
      if (!toMe && !byMe) return false;
    }
    if (filter.tag && parseMessageTag(m.text) !== filter.tag) return false;
    if (!inTime(m.createdAt, filter)) return false;
    if (q) {
      const hay = `${m.text ?? ''} ${m.author?.name ?? ''} ${m.cardId ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function resolveMentionTargets<T extends { participantId: string; name: string }>(
  text: string,
  people: T[],
  meId: string,
): string[] {
  const ids: string[] = [];
  for (const p of people) {
    if (p.participantId === meId) continue;
    if (text.includes(`@${p.name}`)) ids.push(p.participantId);
  }
  return ids;
}

/** AI 長訊息分成結論和細節（舊版 aiParts）：有空行就以第一段為結論，否則前兩行 */
export function aiParts(text: string) {
  const body = text
    .replace(/^\s*\[[^\]\n]{1,40}\]\s*/, '')
    .replace(/^\s*【[^】\n]{1,20}】\s*/, '')
    .replace(/^(?:C-\d{3,}|[A-Z]{2,5}-\d+)[^\n]{0,120}?→\s*@[^：:\n]{1,40}[：:]\s*/, '');
  const gap = body.search(/\n[ \t]*\n/);
  const lines = body.split('\n');
  const head = gap >= 0 ? body.slice(0, gap) : lines.slice(0, 2).join('\n');
  const rest = gap >= 0 ? body.slice(gap) : lines.slice(2).join('\n');
  return { head: head.trim(), rest: rest.trim() };
}
