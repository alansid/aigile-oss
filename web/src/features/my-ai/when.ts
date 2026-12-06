import { L } from '../../shared/i18n';

const two = (n: number) => String(n).padStart(2, '0');
export function when(iso: string) {
  const d = new Date(iso);
  const time = `${two(d.getHours())}:${two(d.getMinutes())}`;
  const day =
    d.toDateString() === new Date().toDateString()
      ? L('今天', 'Today')
      : `${two(d.getMonth() + 1)}/${two(d.getDate())}`;
  return `${day} ${time}`;
}
/** 設定分頁的「更新」時間（含秒） */
export function stamp(iso: string) {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
}

/** 資料夾上次使用時間：今天只寫時分，跨年帶年份 */
export function folderTime(value: string) {
  const date = new Date(value);
  const now = new Date();
  const en = document.documentElement.lang.startsWith('en');
  const locale = en ? 'en-US' : 'zh-TW';
  const time = date.toLocaleTimeString(locale, {
    hour: en ? 'numeric' : '2-digit',
    minute: '2-digit',
    hourCycle: en ? 'h12' : 'h23',
  });
  if (date.toDateString() === now.toDateString()) return (en ? 'Today ' : '今天 ') + time;
  const day = date.toLocaleDateString(locale, {
    month: en ? 'short' : 'numeric',
    day: 'numeric',
    ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' }),
  });
  return day + (en ? ', ' : ' ') + time;
}
