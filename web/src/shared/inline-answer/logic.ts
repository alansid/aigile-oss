// 行內回答純函式：按鈕啟用條件、決策選項與建議標記、卡片通知名單、Enter／IME 送出判斷
import type { Participant } from '../api/types.ts';
import type { Card } from '../cards/types.ts';
import type { InlineRecipient } from './types.ts';

/** need=1 要有文字或附圖；need=2 一定要寫文字（不同意、要求補充、建議） */
export function isInlineFilled(draft: string, need: 0 | 1 | 2, hasAttachments = false): boolean {
  if (need === 0) return true;
  if (draft.trim().length > 0) return true;
  return need === 1 && hasAttachments;
}

export function decisionOptionsOf(card: Pick<Card, 'decision'> | undefined): string[] {
  const opts = card?.decision?.options;
  return opts && opts.length ? opts : ['同意'];
}

const normRec = (s: string | undefined | null) =>
  String(s || '')
    .toLowerCase()
    .replace(/[\s「」『』"'“”‘’。，、；;：:,.!！?？()（）]/g, '');

/** 建議方案文字剛好只對到一個選項才標「建議」，否則回 -1 */
export function recommendedOptionIndex(recommendation: string | undefined | null, options: string[]): number {
  const r = normRec(recommendation);
  const head = normRec(
    String(recommendation || '')
      .trim()
      .split(/[\s，,。.:：、；;！!？?（(]/)[0],
  );
  if (!r) return -1;
  let hits = options
    .map((o, i) => ({ i, t: normRec(o) }))
    .filter(o => o.t && (o.t.length >= 2 ? r.includes(o.t) : r === o.t || head === o.t));
  // 「上線」被「先不上線」包住時算後者
  hits = hits.filter(h => !hits.some(o => o.t !== h.t && o.t.includes(h.t)));
  return hits.length === 1 ? hits[0].i : -1;
}

/** 從文字中解析 @名字（與舊版一致：精確比對成員名稱，忽略自己） */
export function extractMentionedIds(text: string, members: Participant[], meId: string): string[] {
  if (!text || !members.length) return [];
  const resolved: string[] = [];
  const seen = new Set<string>();
  // 長名字優先，避免短名搶先匹配
  const sorted = [...members]
    .filter(m => m.participantId !== meId && m.name)
    .sort((a, b) => b.name.length - a.name.length);
  for (const m of sorted) {
    if (seen.has(m.participantId)) continue;
    const escaped = m.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|\\s)@${escaped}(?=$|\\s|[，。、：；！？,.:;!?])`);
    if (re.test(text)) {
      seen.add(m.participantId);
      resolved.push(m.participantId);
    }
  }
  return resolved;
}

/** 計算一般卡片回覆的「會通知」名單：@ 的人 → 負責人 → 等誰 → 無負責人則建卡人（排除自己與已按 × 者） */
export function computeCardRecipients(params: {
  card: Pick<Card, 'owner' | 'waitFor' | 'createdBy'> | undefined;
  draft: string;
  members: Participant[];
  meId: string;
  removedIds?: ReadonlySet<string>;
}): InlineRecipient[] {
  const { card, draft, members, meId, removedIds } = params;
  if (!card) return [];

  const byId = new Map(members.map(m => [m.participantId, m]));
  const out = new Map<string, { why: string; fallbackName?: string }>();
  const add = (id: string | undefined, why: string, fallbackName?: string) => {
    if (id && id !== meId && !out.has(id)) out.set(id, { why, fallbackName });
  };

  for (const id of extractMentionedIds(draft, members, meId)) add(id, '你 @ 的');
  add(card.owner?.participantId, '負責人', card.owner?.name);
  add(card.waitFor?.participantId, '等誰', card.waitFor?.name);
  if (!card.owner) add(card.createdBy?.participantId, '建卡人', card.createdBy?.name);

  const result: InlineRecipient[] = [];
  for (const [id, info] of out) {
    if (removedIds?.has(id)) continue;
    const m = byId.get(id);
    result.push({
      id,
      why: info.why,
      name: m?.name || info.fallbackName || '?',
      shortCode: '',
    });
  }
  return result;
}

/** 電腦 Enter 送出、Shift+Enter 換行；手機 Enter 換行；Ctrl/Cmd+Enter 都能送；中文組字中（IME）不送 */
export function shouldEnterSend(params: {
  key: string;
  isComposing: boolean;
  keyCode: number;
  defaultPrevented: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  enterSends: boolean;
  isDesktop: boolean;
}): boolean {
  if (params.key !== 'Enter' || params.isComposing || params.keyCode === 229 || params.defaultPrevented) {
    return false;
  }
  if (params.ctrlKey || params.metaKey) return true;
  return !params.shiftKey && !params.altKey && params.enterSends && params.isDesktop;
}
