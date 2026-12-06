// 清單上方那句摘要與排序
import { isAlive, needsToken, tokenLevel } from './ai-state.ts';
import type { MyAiItem } from './types.ts';

const needsYou = (a: MyAiItem, now: number) =>
  needsToken(a, now) || (a.status === 'active' && !!a.skillsWaiting);
export const rankOf = (a: MyAiItem, now: number) =>
  a.status !== 'active' ? 4 : needsYou(a, now) ? 0 : a.isOnline || a.standby ? 1 : 2;

export function summaryOf(items: MyAiItem[], now: number) {
  const active = items.filter(a => a.status === 'active');
  // 過期、快到期分開寫；過期的不算在線
  const expired = active.filter(a => tokenLevel(a.expiresAt, now) === 'expired').length;
  return {
    total: items.length,
    loading: items.some(a => a.launcherLoading),
    expired,
    soon: active.filter(a => needsToken(a, now)).length - expired,
    online: active.filter(a =>
      a.cloud
        ? a.isOnline && a.cloud.state !== 'error'
        : !a.launcherLoading && tokenLevel(a.expiresAt, now) !== 'expired' && isAlive(a, now),
    ).length,
    skills: active.filter(a => !!a.skillsWaiting).length,
  };
}
