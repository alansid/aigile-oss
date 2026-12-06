// 「要你處理」跨元件共用的畫面狀態：這次開頁回覆過的訊息、總覽目前的分頁
import { useSyncExternalStore } from 'react';

function createStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  const subscribe = (fn: () => void) => {
    listeners.add(fn);
    return () => void listeners.delete(fn);
  };
  return {
    get: () => value,
    set: (next: T) => {
      value = next;
      listeners.forEach(fn => fn());
    },
    use: () => useSyncExternalStore(subscribe, () => value),
  };
}

const answered = createStore<ReadonlySet<string>>(new Set());
export const useAnswered = answered.use;
export const markAnswered = (ids: string[]) => answered.set(new Set([...answered.get(), ...ids]));

export interface HubView {
  tab: 'projects' | 'needs' | 'mine';
  filter: 'all' | 'star' | 'lead';
  search: string;
  group: 'type' | 'project';
  cards: 'open' | 'done';
  showAll: boolean;
}
const hubView = createStore<HubView>({
  tab: 'projects',
  filter: 'all',
  search: '',
  group: 'type',
  cards: 'open',
  showAll: false,
});
export const useHubView = hubView.use;
export const setHubView = (patch: Partial<HubView>) => hubView.set({ ...hubView.get(), ...patch });

/** 從總覽點進收件匣：要標出的那一項；acceptOnly＝只看待驗收 */
export interface InboxFocus {
  key?: string;
  acceptOnly?: boolean;
  until: number;
}
const inboxFocus = createStore<InboxFocus>({ until: 0 });
export const useInboxFocus = inboxFocus.use;
export const setInboxFocus = (next: InboxFocus) => inboxFocus.set(next);
