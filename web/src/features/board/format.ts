// 看板甲各頁共用的時間寫法（照舊版）
import { lang } from '../../shared/i18n';

export function agoText(iso: string | null | undefined, now = Date.now()) {
  if (lang() === 'en') {
    if (!iso) return 'Never online';
    const minutes = Math.floor((now - Date.parse(iso)) / 60000);
    if (!minutes) return 'Just now';
    const [count, unit] =
      minutes < 60
        ? ([minutes, 'minute'] as const)
        : minutes < 1440
          ? ([Math.floor(minutes / 60), 'hour'] as const)
          : ([Math.floor(minutes / 1440), 'day'] as const);
    return new Intl.RelativeTimeFormat('en').format(-count, unit);
  }
  if (!iso) return '從未上線'; // i18n-ok：這支自己分中英
  const min = Math.floor((now - Date.parse(iso)) / 60000);
  if (min < 1) return '剛剛'; // i18n-ok
  if (min < 60) return `${min} 分鐘前`; // i18n-ok
  if (min < 1440) return `${Math.floor(min / 60)} 小時前`; // i18n-ok
  return `${Math.floor(min / 1440)} 天前`; // i18n-ok
}

export const ageDays = (iso: string | null | undefined) =>
  iso ? (Date.now() - Date.parse(iso)) / 86400000 : Infinity;

const two = (n: number) => String(n).padStart(2, '0');
export const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${two(d.getHours())}:${two(d.getMinutes())}`;
};
export const fmtTime = (iso: string) => `${fmtDate(iso)}:${two(new Date(iso).getSeconds())}`;
