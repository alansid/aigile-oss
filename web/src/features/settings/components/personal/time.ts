// 個人設定與裝置共用的時間寫法（舊版 agoText、fmtDate）
import { L } from '../../../../shared/i18n';

export function agoText(iso?: string | null) {
  if (!iso) return L('從未上線', 'Never online');
  const min = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (min < 1) return L('剛剛', 'Just now');
  if (min < 60) return L(`${min} 分鐘前`, `${min} min ago`);
  if (min < 1440) return L(`${Math.floor(min / 60)} 小時前`, `${Math.floor(min / 60)} h ago`);
  return L(`${Math.floor(min / 1440)} 天前`, `${Math.floor(min / 1440)} d ago`);
}

export function shortDate(iso: string) {
  const d = new Date(iso);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${two(d.getHours())}:${two(d.getMinutes())}`;
}
