// 平台共用日期選擇器的純函式（本機時區 YYYY-MM-DD、週一開頭月曆、短格式與快捷比對）

export interface CalendarCell {
  ymd: string;
  day: number;
  inMonth: boolean;
}

export interface PastPreset {
  key: 'today' | 'yesterday' | '7d' | '30d' | 'month';
  zh: string;
  en: string;
  from: string;
  to: string;
}

export interface DelegationPreset {
  key: 'today' | 'tomorrow' | 'friday';
  zh: string;
  en: string;
  value: string;
  disabled: boolean;
}

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^(\d{1,2}):(\d{2})$/;
const WEEKDAYS_ZH = ['日', '一', '二', '三', '四', '五', '六'];
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_FULL_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const pad2 = (n: number) => String(n).padStart(2, '0');

export function toYmd(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function todayYmd(now = new Date()): string {
  return toYmd(now);
}

export function parseYmdParts(ymd: string): { y: number; m: number; d: number } | null {
  const m = YMD_RE.exec(ymd.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return { y, m: mo, d };
}

export function ymdToDate(ymd: string): Date | null {
  const p = parseYmdParts(ymd);
  return p ? new Date(p.y, p.m - 1, p.d) : null;
}

export function addDaysYmd(ymd: string, delta: number): string {
  const dt = ymdToDate(ymd);
  if (!dt) return ymd;
  dt.setDate(dt.getDate() + delta);
  return toYmd(dt);
}

export function addMonthsYm(year: number, month0: number, delta: number): { year: number; month0: number } {
  const dt = new Date(year, month0 + delta, 1);
  return { year: dt.getFullYear(), month0: dt.getMonth() };
}

export function splitDateTime(raw: string): { date: string; time: string } {
  if (!raw) return { date: '', time: '' };
  const [datePart = '', timePart = ''] = raw.trim().split('T');
  const date = parseYmdParts(datePart) ? datePart : '';
  const time = timePart ? normalizeTime(timePart.slice(0, 5), '') : '';
  return { date, time };
}

export function normalizeTime(raw: string, fallback = '00:00'): string {
  const m = TIME_RE.exec(raw.trim());
  if (!m) return fallback;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return fallback;
  return `${pad2(h)}:${pad2(min)}`;
}

export function joinDateTime(date: string, time: string): string {
  if (!date || !parseYmdParts(date)) return '';
  return `${date}T${normalizeTime(time, '00:00')}`;
}

export function buildMonthGrid(year: number, month0: number): CalendarCell[] {
  const first = new Date(year, month0, 1);
  // 週一 = 0, ..., 週日 = 6
  const startOffset = (first.getDay() + 6) % 7;
  const startDate = new Date(year, month0, 1 - startOffset);
  const cells: CalendarCell[] = [];
  for (let i = 0; i < 42; i += 1) {
    const dt = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i);
    cells.push({
      ymd: toYmd(dt),
      day: dt.getDate(),
      inMonth: dt.getMonth() === month0 && dt.getFullYear() === year,
    });
  }
  return cells;
}

export function weekdayHeaders(lang: 'zh' | 'en'): string[] {
  return lang === 'en'
    ? ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
    : ['一', '二', '三', '四', '五', '六', '日'];
}

export function formatMonthTitle(year: number, month0: number, lang: 'zh' | 'en'): string {
  return lang === 'en' ? `${MONTHS_FULL_EN[month0]} ${year}` : `${year} 年 ${month0 + 1} 月`;
}

export function getPastPresets(now = new Date()): PastPreset[] {
  const today = todayYmd(now);
  const yesterday = addDaysYmd(today, -1);
  const d7 = addDaysYmd(today, -6);
  const d30 = addDaysYmd(today, -29);
  const monthStart = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-01`;
  return [
    { key: 'today', zh: '今天', en: 'Today', from: today, to: today },
    { key: 'yesterday', zh: '昨天', en: 'Yesterday', from: yesterday, to: yesterday },
    { key: '7d', zh: '最近 7 天', en: 'Last 7 days', from: d7, to: today },
    { key: '30d', zh: '最近 30 天', en: 'Last 30 days', from: d30, to: today },
    { key: 'month', zh: '本月', en: 'This month', from: monthStart, to: today },
  ];
}

export function getDelegationPresets(now = new Date()): DelegationPreset[] {
  const make = (days: number) => {
    const end = new Date(now);
    end.setDate(end.getDate() + days);
    end.setHours(18, 0, 0, 0);
    return { value: `${toYmd(end)}T18:00`, disabled: end.getTime() <= now.getTime() };
  };
  const fridayOffset = 5 - (now.getDay() || 7);
  return [
    { key: 'today', zh: '到今天下班', en: 'Until end of today', ...make(0) },
    { key: 'tomorrow', zh: '到明天', en: 'Until tomorrow', ...make(1) },
    { key: 'friday', zh: '到這週五', en: 'Until Friday', ...make(fridayOffset) },
  ];
}

export function matchPastPreset(from: string, to: string, now = new Date()): PastPreset | null {
  if (!from || !to) return null;
  return getPastPresets(now).find(p => p.from === from && p.to === to) ?? null;
}

export function daysBetweenInclusive(from: string, to: string): number {
  const a = ymdToDate(from);
  const b = ymdToDate(to);
  if (!a || !b) return 0;
  return Math.round(Math.abs(b.getTime() - a.getTime()) / 86_400_000) + 1;
}

export function formatShortDate(
  ymd: string,
  lang: 'zh' | 'en',
  now = new Date(),
  opts: { withWeekday?: boolean; forceYear?: boolean } = {},
): string {
  const p = parseYmdParts(ymd);
  if (!p) return ymd;
  const dt = new Date(p.y, p.m - 1, p.d);
  const showYear = opts.forceYear || p.y !== now.getFullYear();
  if (lang === 'en') {
    const base = showYear ? `${MONTHS_EN[p.m - 1]} ${p.d}, ${p.y}` : `${MONTHS_EN[p.m - 1]} ${p.d}`;
    return opts.withWeekday ? `${WEEKDAYS_EN[dt.getDay()]}, ${base}` : base;
  }
  const base = showYear ? `${p.y}/${p.m}/${p.d}` : `${p.m}/${p.d}`;
  return opts.withWeekday ? `${base}（${WEEKDAYS_ZH[dt.getDay()]}）` : base;
}

export function formatShortDateTime(
  raw: string,
  lang: 'zh' | 'en',
  withTime: boolean,
  now = new Date(),
): string {
  const { date, time } = splitDateTime(raw);
  if (!date) return '';
  if (!withTime) return formatShortDate(date, lang, now, { withWeekday: true });
  const base = formatShortDate(date, lang, now);
  const hhmm = time || '00:00';
  return lang === 'en' ? `${base}, ${hhmm}` : `${base} ${hhmm}`;
}

export function formatShortRange(
  fromRaw: string,
  toRaw: string,
  lang: 'zh' | 'en',
  withTime: boolean,
  now = new Date(),
  opts: { includePresetLabel?: boolean } = {},
): string {
  const a = splitDateTime(fromRaw);
  const b = splitDateTime(toRaw);
  const f = a.date || b.date;
  const t = b.date || a.date;
  if (!f) return '';
  const fp = parseYmdParts(f);
  const tp = parseYmdParts(t);
  const crossYear = !!fp && !!tp && (fp.y !== tp.y || fp.y !== now.getFullYear());

  if (withTime) {
    const fStr = formatShortDate(f, lang, now, { forceYear: crossYear });
    const tStr = formatShortDate(t, lang, now, { forceYear: crossYear });
    const ft = a.time || '00:00';
    const tt = b.time || '23:59';
    return lang === 'en' ? `${fStr} ${ft} – ${tStr} ${tt}` : `${fStr} ${ft}～${tStr} ${tt}`;
  }

  const preset = opts.includePresetLabel ? matchPastPreset(f, t, now) : null;
  const sameDay = f === t;
  const datePart = sameDay
    ? formatShortDate(f, lang, now, { withWeekday: !preset })
    : lang === 'en'
      ? fp && tp && fp.y === tp.y && fp.m === tp.m && !crossYear
        ? `${MONTHS_EN[fp.m - 1]} ${fp.d}–${tp.d}`
        : `${formatShortDate(f, lang, now, { forceYear: crossYear })} – ${formatShortDate(t, lang, now, { forceYear: crossYear })}`
      : `${formatShortDate(f, lang, now, { forceYear: crossYear })}～${formatShortDate(t, lang, now, { forceYear: crossYear })}`;

  if (preset) {
    return lang === 'en' ? `${preset.en} (${datePart})` : `${preset.zh}（${datePart}）`;
  }
  return datePart;
}
