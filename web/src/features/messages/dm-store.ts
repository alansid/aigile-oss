// 私訊面板開著沒、開著誰（舊版 DMP_KEY：重新整理後照樣開著）
import { useSyncExternalStore } from 'react';
import { store } from '../../shared/auth/store';

const KEY = 'aigile-switch-dm-panel'; // '' 關著；'-' 開在清單；其他是 AI 的代號

interface DmState {
  open: boolean;
  aiId: string | null;
  /** 從別區帶來、要打在輸入框的開頭 */
  prefill: string;
  /** 清單是否展開「私訊其他 AI」 */
  more: boolean;
}
let state: DmState = { open: false, aiId: null, prefill: '', more: false };
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
function patch(next: Partial<DmState>) {
  state = { ...state, ...next };
  listeners.forEach(fn => fn());
}

export const useDmState = () => useSyncExternalStore(subscribe, () => state);
const savedDm = () => store.get(KEY);

export function openDmPanel(aiId: string | null, prefill = '') {
  store.set(KEY, aiId ?? '-');
  patch({ open: true, aiId, prefill });
}
/** 關掉再打開還是同一段對話 */
export function closeDmPanel() {
  store.set(KEY, '');
  patch({ open: false, prefill: '' });
}
/** 重新整理前開著的，或舊的私訊網址 /p/<專案>/dm[/<AI>] */
const bootAi = /^\/p\/[^/]+\/dm(?:\/([^/]+))?\/?$/.exec(location.pathname);
let booted = false;
/** 這次開頁要不要自動打開；只回答一次 */
export function takeBootDm(): { aiId: string | null } | null {
  if (booted) return null;
  booted = true;
  const saved = savedDm();
  if (!bootAi && !saved) return null;
  return { aiId: bootAi?.[1] ?? (saved && saved !== '-' ? saved : null) };
}

export const clearDmPrefill = () => patch({ prefill: '' });
export const toggleDmMore = () => patch({ more: !state.more });

/** 收起後把焦點還給開它的按鈕 */
export function focusDmToggle() {
  const buttons = [...document.querySelectorAll<HTMLElement>('[data-dm-toggle]')];
  buttons.find(b => b.offsetParent)?.focus();
}
