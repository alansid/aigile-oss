// 切換專案選單的純邏輯：位置、篩選、鍵盤移動
import type { MenuPlacement } from '../../shared/ui/menu';

/** 專案超過這個數量才出現搜尋框 */
export const SEARCH_FROM = 8;

type Box = { top: number; right: number; bottom: number; width: number };

/**
 * 選單掛在 ⇅ 按鈕上，用位移讓它對齊整張專案卡：左右同寬、卡片下緣往下 4px。
 * 側欄收合時卡片太窄，改開在右邊、固定 240。
 */
export function placeUnderCard(card: Box, button: Box, narrow: boolean): MenuPlacement {
  if (narrow)
    return {
      side: 'right',
      align: 'start',
      sideOffset: card.right - button.right + 6,
      alignOffset: card.top - button.top,
      width: 240,
    };
  return {
    side: 'bottom',
    align: 'end',
    sideOffset: card.bottom - button.bottom + 4,
    alignOffset: button.right - card.right,
    width: card.width,
  };
}

/** 把名稱切成「前、符合、後」，不分大小寫；沒符合就整段放前面 */
export function splitMatch(name: string, query: string): [string, string, string] {
  const q = query.trim().toLowerCase();
  const at = q ? name.toLowerCase().indexOf(q) : -1;
  if (at < 0) return [name, '', ''];
  return [name.slice(0, at), name.slice(at, at + q.length), name.slice(at + q.length)];
}

export function matches(name: string, query: string) {
  return name.toLowerCase().includes(query.trim().toLowerCase());
}

/** ↑↓ 移動，頭尾相接；-1 是還沒選到任何一列 */
export function moveActive(active: number, step: 1 | -1, total: number) {
  if (!total) return -1;
  if (active < 0) return step === 1 ? 0 : total - 1;
  return (active + step + total) % total;
}
