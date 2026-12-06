// 別區要求「打開跟某隻 AI 的私訊」（舊版 openDm）：私訊面板在外框，訂閱這裡
import { useSyncExternalStore } from 'react';

export interface DmRequest {
  aiId: string;
  /** 幫忙先打好的開頭 */
  text?: string;
  /** 這則通知所在的專案；目前這裡不能私訊時優先切過去 */
  project?: string | null;
  /** 呼叫端自己已經切到這個專案：等畫面到了再打開 */
  waitFor?: string;
}
let pending: DmRequest | null = null;
const listeners = new Set<() => void>();
const set = (next: DmRequest | null) => {
  pending = next;
  listeners.forEach(fn => fn());
};
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export const requestDm = (request: DmRequest) => set({ ...request });
export const clearDmRequest = () => set(null);
export const useDmRequest = () => useSyncExternalStore(subscribe, () => pending);
