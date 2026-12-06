// 電腦清單的顯示：同名同系統的舊登記、資料夾的短路徑
import { L } from '../../shared/i18n';
import { when } from './when';
import type { Computer } from './types.ts';

export const seenText = (c: Computer) =>
  c.online
    ? L('在線', 'Online')
    : c.lastSeenAt
      ? L('離線 · 最後在線 ', 'Offline · last seen ') + when(c.lastSeenAt)
      : L('離線', 'Offline');

/** 不在線、又有同名同系統的另一筆在線或比較晚上線：算「舊的電腦」（同一台重新配對留下的） */
export function oldComputers(list: Computer[]) {
  const at = (c: Computer) => Date.parse(c.lastSeenAt || '') || 0;
  return new Set(
    list
      .filter(
        c =>
          !c.online &&
          list.some(
            x => x !== c && x.name === c.name && x.platform === c.platform && (x.online || at(x) > at(c)),
          ),
      )
      .map(c => c.id),
  );
}
export const platformName = (key: string) =>
  (({ win32: 'Windows', darwin: 'macOS', linux: 'Linux' }) as Record<string, string>)[key] || key;
export const folderName = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) || path;
export function shortPath(path: string) {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.length > 2 ? '…' + path.slice(path.lastIndexOf(parts.at(-2)!)) : path;
}
