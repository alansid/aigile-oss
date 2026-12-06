// 訊息裡「請開：/ask/q_N」的「打開」：記下要開哪一則流程問答，由畫面上的 FlowQaHost 開視窗
import { useSyncExternalStore } from 'react';

let current = '';
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export function openFlowQa(id: string) {
  current = id;
  listeners.forEach(fn => fn());
}
export const useOpenFlowQa = () => useSyncExternalStore(subscribe, () => current);
