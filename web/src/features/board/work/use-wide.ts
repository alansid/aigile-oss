import { useSyncExternalStore } from 'react';

/** 舊版看板的寬窄分界（900px） */
const query = matchMedia('(min-width: 900px)');
const subscribe = (fn: () => void) => {
  query.addEventListener('change', fn);
  return () => query.removeEventListener('change', fn);
};
export const useWide = () => useSyncExternalStore(subscribe, () => query.matches);
