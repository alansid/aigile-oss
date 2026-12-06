// 工作頁的畫面狀態：換頁回來照舊（舊版全域的 work 物件）。伺服器資料不放這裡
import { useSyncExternalStore } from 'react';
import { store } from '../../../shared/auth/store';
import { clearedBy, readSaved, writeSaved, type ChipKey } from './filter-text';
import { EMPTY_FILTERS, type WorkFilters } from './logic';

const VIEW_KEY = 'aigile-switch-work-view';
const FILTER_KEY = 'aigile-switch-work-flt';

export interface WorkState extends WorkFilters {
  /** A＝工作總覽、B＝看板 */
  view: 'A' | 'B';
  /** 窄版看板目前看哪一欄 */
  mCol: string;
  showArchived: boolean;
  /** 目前的篩選是哪個專案的 */
  project: string;
  /** 篩選那一列開著 */
  fltOpen: boolean;
  /** 開著哪一個下拉 */
  wfOpen: string;
  /** 看板上勾起來要批次改的卡 */
  batchSel: string[];
  /** 勾起來要一起驗收通過的卡 */
  doneSel: string[];
  /** 工作總覽下面清單看哪一類 */
  filter: string;
  /** 搜尋到的已封存那一組是否展開 */
  archOpen: boolean;
}

let state: WorkState = {
  ...EMPTY_FILTERS,
  view: store.get(VIEW_KEY) === 'B' ? 'B' : 'A',
  mCol: '進行中',
  showArchived: false,
  project: '',
  fltOpen: false,
  wfOpen: '',
  batchSel: [],
  doneSel: [],
  filter: 'open',
  archOpen: false,
};
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export const getWorkState = () => state;
export function setWorkState(patch: Partial<WorkState>) {
  state = { ...state, ...patch };
  if (patch.view) store.set(VIEW_KEY, patch.view);
  listeners.forEach(fn => fn());
}
export const useWorkState = () => useSyncExternalStore(subscribe, getWorkState);

/** 篩選每個專案各記一份在這台瀏覽器 */
export function setFilters(patch: Partial<WorkFilters>) {
  setWorkState(patch);
  if (state.project) store.set(FILTER_KEY, writeSaved(store.get(FILTER_KEY), state.project, state));
}
export const clearFilter = (key: ChipKey) => setFilters(clearedBy(key));
export function clearAllFilters() {
  setWorkState({ wfOpen: '' });
  setFilters(EMPTY_FILTERS);
}

/** 換專案：載入那個專案存的篩選；子卡篩選不跟著走 */
export function enterProject(project: string) {
  if (state.project === project) return;
  setWorkState({
    ...readSaved(store.get(FILTER_KEY), project),
    project,
    parent: '',
    wfOpen: '',
    batchSel: [],
    doneSel: [],
  });
}
