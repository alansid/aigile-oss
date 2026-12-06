// 打 # 跳出卡片選單：觸發位置、排序與搜尋（照舊版 findCardRefTrigger、cardRefCandidates）
import type { Card } from '../cards';

export interface CardRefTrigger {
  start: number;
  end: number;
  query: string;
}

/** 開頭或空白後面的 #字串才算（C# 不觸發） */
export function findCardRefTrigger(before: string): CardRefTrigger | null {
  const found = /(?:^|\s)(#([^\s#]*))$/.exec(before);
  if (!found) return null;
  return { start: before.length - found[1]!.length, end: before.length, query: found[2]! };
}

export interface CardRefScope {
  /** 只列這個專案的卡 */
  project?: string | null;
  /** 跨專案：列我的專案（mine 沒給就不篩） */
  allProjects?: boolean;
  mine?: string[];
  /** 自己這張不列 */
  selfId?: string;
}

export function cardRefCandidates(
  cards: Iterable<Card>,
  raw: string,
  titleOf: (card: Card) => string,
  { project, allProjects, mine, selfId }: CardRefScope,
): Card[] {
  const q = raw.trim().toLowerCase();
  const list: { card: Card; rank: number; at: number }[] = [];
  for (const card of cards) {
    if (card.status === '已封存' || card.cardId === selfId) continue;
    if (allProjects) {
      if (mine?.length && !mine.includes(card.project)) continue;
    } else if (project && card.project !== project) continue;
    const key = card.cardId.toLowerCase();
    const number = key.slice(key.indexOf('-') + 1);
    let rank = 0;
    if (q) {
      if (key === q || number === q) rank = 0;
      else if (key.startsWith(q) || number.startsWith(q)) rank = 1;
      else if (key.includes(q)) rank = 2;
      else if (titleOf(card).toLowerCase().includes(q)) rank = 3;
      else continue;
    }
    list.push({ card, rank, at: Date.parse(card.updatedAt || card.createdAt || '') || 0 });
  }
  list.sort((a, b) => a.rank - b.rank || b.at - a.at);
  return list.slice(0, q ? 20 : 8).map(x => x.card);
}
