// 回覆之後「算進卡片流程了沒」：記在被回覆的那則訊息上（這次開頁期間一直看得到，跟選項鈕送出後的提示一致）
import { useSyncExternalStore } from 'react';
import type { FlowNote } from './types';

let notes: ReadonlyMap<string, FlowNote> = new Map();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export function setFlowNote(messageId: string, note?: FlowNote) {
  if (!note) return;
  notes = new Map(notes).set(messageId, note);
  listeners.forEach(fn => fn());
}
export const useFlowNoteOf = (messageId: string) =>
  useSyncExternalStore(subscribe, () => notes.get(messageId));
