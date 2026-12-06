// 每隻 AI 用的工具記在這個瀏覽器（不改資料庫）；鍵名跟舊版一樣
import { useState } from 'react';
import { store } from '../../shared/auth/store';
import { toolName } from './tools';
import type { MyAiItem } from './types';

const KEY = 'aigile-ai-tools';
function saved(): Record<string, string> {
  try {
    return JSON.parse(store.get(KEY) || '{}');
  } catch {
    return {}; // 存的內容壞了：當作沒選過
  }
}
export function useTools(off: Set<string>) {
  const [picked, setPicked] = useState<Record<string, string>>({});
  return {
    /** 這次選的 → 啟動器登記的 → 上次接入檢查回報的 → 這個瀏覽器記的；被管理員關掉＝當沒選 */
    of(ai: MyAiItem) {
      const id = ai.participantId;
      const v = [picked[id], ai.launcher?.registered ? ai.launcher.tool : '', ai.tool, saved()[id]].find(x =>
        toolName(x),
      );
      return v && !off.has(v) ? v : '';
    },
    closed: (ai: MyAiItem) => [ai.tool, saved()[ai.participantId]].find(v => v && off.has(v)) ?? '',
    set(ai: Pick<MyAiItem, 'participantId'>, v: string) {
      setPicked(p => ({ ...p, [ai.participantId]: v }));
      store.set(KEY, JSON.stringify({ ...saved(), [ai.participantId]: v }));
    },
  };
}
export type Tools = ReturnType<typeof useTools>;
