// 訊息附件保存時間的說法（/api/me 的 fileTtlHours，沒給＝24 小時）
import { L } from '../i18n/index.ts';

export function ttlParts(hours: number): ['m' | 'd' | 'h', number] {
  if (hours < 1) return ['m', Math.max(1, Math.round(hours * 60))];
  if (hours >= 48 && hours % 24 === 0) return ['d', hours / 24];
  return ['h', Math.round(hours)];
}
export function ttlLabel(hours: number | undefined) {
  const [unit, n] = ttlParts(Number(hours) || 24);
  const zh = unit === 'm' ? `${n} 分鐘` : unit === 'd' ? `${n} 天` : `${n} 小時`;
  const en = { m: 'minute', d: 'day', h: 'hour' }[unit];
  return L(zh, `${n} ${en}${n === 1 ? '' : 's'}`);
}
