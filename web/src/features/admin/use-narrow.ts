// 管理員設定的手機版面斷點（舊版 narrowPerm：max-width 899px）
import { useSyncExternalStore } from 'react';

const QUERY = '(max-width: 899px)';

function subscribe(onChange: () => void) {
  const media = window.matchMedia(QUERY);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

export function useNarrow(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches);
}
