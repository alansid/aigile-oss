// 平台共用日期選擇器：快捷＋中文/英文週一開頭月曆＋單日／範圍／含時間三種模式
import * as Popover from '@radix-ui/react-popover';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { L } from '../i18n';
import './date-picker.css';
import {
  addDaysYmd,
  addMonthsYm,
  buildMonthGrid,
  daysBetweenInclusive,
  formatMonthTitle,
  formatShortDate,
  formatShortDateTime,
  formatShortRange,
  getDelegationPresets,
  getPastPresets,
  joinDateTime,
  matchPastPreset,
  normalizeTime,
  parseYmdParts,
  splitDateTime,
  todayYmd,
  weekdayHeaders,
} from './date-picker-utils';

export type DatePickerMode = 'single' | 'range';
export type DatePickerPresetSet = 'past' | 'delegation' | 'none';

export interface DatePickerProps {
  mode: DatePickerMode;
  withTime?: boolean;
  /** single 模式的值：YYYY-MM-DD（含時間為 YYYY-MM-DDTHH:MM） */
  value?: string;
  onChange?: (value: string) => void;
  /** range 模式的值：YYYY-MM-DD（含時間為 YYYY-MM-DDTHH:MM） */
  from?: string;
  to?: string;
  onRangeChange?: (from: string, to: string) => void;
  /** 最小／最大可選日期（YYYY-MM-DD 或 'today'） */
  minDate?: string;
  maxDate?: string;
  presets?: DatePickerPresetSet;
  placeholder?: string;
  ariaLabel: string;
  variant?: 'field' | 'pill';
  disabled?: boolean;
  clearable?: boolean;
  className?: string;
  triggerAttrs?: Record<string, string | boolean | undefined>;
  side?: 'bottom' | 'right' | 'top' | 'left';
  align?: 'start' | 'center' | 'end';
  footerHint?: string;
  /** 一出現就打開面板 */
  autoOpen?: boolean;
  /** 自動打開的面板什麼都沒選就關掉 */
  onDismiss?: () => void;
}

const TIME_QUICK = ['09:00', '12:00', '18:00'];

function CalendarIcon({ clock }: { clock?: boolean }) {
  if (clock) {
    return (
      <svg
        className="dp-ico"
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
    );
  }
  return (
    <svg
      className="dp-ico"
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </svg>
  );
}

export function DatePicker(props: DatePickerProps) {
  const {
    mode,
    withTime = false,
    value = '',
    onChange,
    from = '',
    to = '',
    onRangeChange,
    minDate,
    maxDate,
    presets = 'past',
    placeholder,
    ariaLabel,
    variant = 'field',
    disabled = false,
    clearable = true,
    className = '',
    triggerAttrs,
    side = 'bottom',
    align = 'start',
    footerHint,
    autoOpen = false,
    onDismiss,
  } = props;

  const lang = L('zh', 'en') === 'en' ? 'en' : 'zh';
  const today = todayYmd();
  const minYmd = minDate === 'today' ? today : minDate || '';
  const maxYmd = maxDate === 'today' ? today : maxDate || '';

  const [open, setOpen] = useState(false);
  /** 這次是自動打開的：什麼都沒選就關掉時要通知外面 */
  const autoOpened = useRef(false);

  // 草稿狀態：開啟面板時同步自外部 props，含時間模式按「完成」才送出
  const [draftFrom, setDraftFrom] = useState('');
  const [draftTo, setDraftTo] = useState('');
  const [draftFromTime, setDraftFromTime] = useState('00:00');
  const [draftToTime, setDraftToTime] = useState('23:59');
  const [pickingEnd, setPickingEnd] = useState(false);
  const [hoverYmd, setHoverYmd] = useState('');

  const [viewYm, setViewYm] = useState(() => {
    const base = parseYmdParts(today)!;
    return { year: base.y, month0: base.m - 1 };
  });
  const [focusedYmd, setFocusedYmd] = useState(today);
  const gridRef = useRef<HTMLDivElement | null>(null);

  const isDisabledDay = (ymd: string) => {
    if (minYmd && ymd < minYmd) return true;
    if (maxYmd && ymd > maxYmd) return true;
    return false;
  };

  function syncDraftOnOpen() {
    if (mode === 'single') {
      const sp = splitDateTime(value);
      setDraftFrom(sp.date);
      setDraftTo(sp.date);
      setDraftFromTime(sp.time || (presets === 'delegation' ? '18:00' : '00:00'));
      setPickingEnd(false);
      setHoverYmd('');
      const focus = sp.date || today;
      const parts = parseYmdParts(focus) || parseYmdParts(today)!;
      setViewYm({ year: parts.y, month0: parts.m - 1 });
      setFocusedYmd(focus);
    } else {
      const spF = splitDateTime(from);
      const spT = splitDateTime(to);
      setDraftFrom(spF.date);
      setDraftTo(spT.date);
      setDraftFromTime(spF.time || '00:00');
      setDraftToTime(spT.time || '23:59');
      setPickingEnd(false);
      setHoverYmd('');
      const focus = spT.date || spF.date || today;
      const parts = parseYmdParts(focus) || parseYmdParts(today)!;
      setViewYm({ year: parts.y, month0: parts.m - 1 });
      setFocusedYmd(focus);
    }
  }

  function handleOpenChange(next: boolean) {
    if (disabled) return;
    if (next) {
      autoOpened.current = false;
      syncDraftOnOpen();
      setOpen(true);
    } else {
      // 範圍模式只點一天就關閉：開始 = 結束 = 那天（UX C）
      if (mode === 'range' && !withTime && pickingEnd && draftFrom) {
        onRangeChange?.(draftFrom, draftFrom);
      } else if (autoOpened.current) {
        onDismiss?.();
      }
      autoOpened.current = false;
      setOpen(false);
      setPickingEnd(false);
      setHoverYmd('');
    }
  }

  // 晚一拍才開：剛關掉的下拉會把焦點還給它的按鈕，太早開會被當成點到外面而關掉
  useEffect(() => {
    if (!autoOpen) return;
    const timer = setTimeout(() => {
      handleOpenChange(true);
      autoOpened.current = true;
    });
    return () => clearTimeout(timer);
    // 只在出現的那一次打開
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 鍵盤移動焦點日期時自動 focus 該格
  useEffect(() => {
    if (!open) return;
    const btn = gridRef.current?.querySelector<HTMLButtonElement>(`button[data-ymd="${focusedYmd}"]`);
    if (btn && document.activeElement && gridRef.current?.contains(document.activeElement)) {
      btn.focus();
    }
  }, [focusedYmd, open, viewYm]);

  const pastPresets = presets === 'past' ? getPastPresets() : [];
  const delPresets = presets === 'delegation' ? getDelegationPresets() : [];

  const activePastKey = useMemo(() => {
    if (presets !== 'past') return '';
    const f = open ? draftFrom : mode === 'single' ? splitDateTime(value).date : splitDateTime(from).date;
    const t = open ? draftTo : mode === 'single' ? splitDateTime(value).date : splitDateTime(to).date;
    return matchPastPreset(f, t)?.key ?? '';
  }, [presets, open, draftFrom, draftTo, mode, value, from, to]);

  const activeDelKey =
    presets === 'delegation'
      ? (delPresets.find(p => p.value === (open ? joinDateTime(draftFrom, draftFromTime) : value))?.key ?? '')
      : '';

  const cells = useMemo(() => buildMonthGrid(viewYm.year, viewYm.month0), [viewYm]);

  function applyPastPreset(p: (typeof pastPresets)[number]) {
    if (mode === 'single') {
      const out = withTime ? joinDateTime(p.from, '00:00') : p.from;
      onChange?.(out);
    } else {
      const outF = withTime ? joinDateTime(p.from, '00:00') : p.from;
      const outT = withTime ? joinDateTime(p.to, '23:59') : p.to;
      onRangeChange?.(outF, outT);
    }
    setOpen(false);
    setPickingEnd(false);
    setHoverYmd('');
  }

  function applyDelPreset(p: (typeof delPresets)[number]) {
    if (p.disabled) return;
    onChange?.(p.value);
    setOpen(false);
  }

  function commitWithTime() {
    if (mode === 'single') {
      const d = draftFrom || today;
      onChange?.(joinDateTime(d, normalizeTime(draftFromTime, '00:00')));
    } else {
      let a = draftFrom;
      let b = draftTo || draftFrom;
      let ta = normalizeTime(draftFromTime, '00:00');
      let tb = normalizeTime(draftToTime, '23:59');
      if (!a) {
        onRangeChange?.('', '');
        setOpen(false);
        return;
      }
      if (a > b) {
        [a, b] = [b, a];
        [ta, tb] = [tb, ta];
      }
      onRangeChange?.(joinDateTime(a, ta), joinDateTime(b, tb));
    }
    setOpen(false);
    setPickingEnd(false);
    setHoverYmd('');
  }

  function clickDay(ymd: string) {
    if (isDisabledDay(ymd)) return;
    setFocusedYmd(ymd);
    if (mode === 'single') {
      setDraftFrom(ymd);
      setDraftTo(ymd);
      if (!withTime) {
        onChange?.(ymd);
        setOpen(false);
      }
      return;
    }

    // 範圍模式
    if (!pickingEnd) {
      setDraftFrom(ymd);
      setDraftTo('');
      setPickingEnd(true);
      setHoverYmd(ymd);
      return;
    }

    let a = draftFrom;
    let b = ymd;
    if (b < a) [a, b] = [b, a];
    setDraftFrom(a);
    setDraftTo(b);
    setPickingEnd(false);
    setHoverYmd('');
    if (!withTime) {
      onRangeChange?.(a, b);
      setOpen(false);
    }
  }

  function handleClear() {
    setDraftFrom('');
    setDraftTo('');
    setPickingEnd(false);
    setHoverYmd('');
    if (mode === 'single') onChange?.('');
    else onRangeChange?.('', '');
    setOpen(false);
  }

  function moveFocus(deltaDays: number) {
    const next = addDaysYmd(focusedYmd, deltaDays);
    const parts = parseYmdParts(next);
    if (parts) {
      setFocusedYmd(next);
      setViewYm({ year: parts.y, month0: parts.m - 1 });
    }
  }

  function onGridKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      moveFocus(1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      moveFocus(-1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveFocus(7);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveFocus(-7);
    } else if (e.key === 'PageDown') {
      e.preventDefault();
      const next = addMonthsYm(viewYm.year, viewYm.month0, 1);
      setViewYm(next);
      setFocusedYmd(`${next.year}-${String(next.month0 + 1).padStart(2, '0')}-01`);
    } else if (e.key === 'PageUp') {
      e.preventDefault();
      const next = addMonthsYm(viewYm.year, viewYm.month0, -1);
      setViewYm(next);
      setFocusedYmd(`${next.year}-${String(next.month0 + 1).padStart(2, '0')}-01`);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      clickDay(focusedYmd);
    }
  }

  // 顯示在欄位按鈕上的短格式文字
  const hasValue = mode === 'single' ? Boolean(value) : Boolean(from || to);
  const displayLabel = useMemo(() => {
    if (mode === 'single') {
      return value ? formatShortDateTime(value, lang, withTime) : '';
    }
    return from || to
      ? formatShortRange(from, to, lang, withTime, new Date(), {
          includePresetLabel: presets === 'past' && !withTime,
        })
      : '';
  }, [mode, value, from, to, lang, withTime, presets]);

  // 預覽範圍（滑鼠懸停虛線）
  const [hoverStart, hoverEnd] = useMemo(() => {
    if (mode !== 'range' || !pickingEnd || !draftFrom || !hoverYmd) return ['', ''];
    return hoverYmd < draftFrom ? [hoverYmd, draftFrom] : [draftFrom, hoverYmd];
  }, [mode, pickingEnd, draftFrom, hoverYmd]);

  // 底部摘要文字
  const footSummary = useMemo(() => {
    if (footerHint && (!draftFrom || mode === 'single')) return footerHint;
    if (mode === 'single') {
      if (!withTime) return L('點一天就選好、自動關閉', 'One click picks and closes');
      return draftFrom
        ? formatShortDateTime(joinDateTime(draftFrom, draftFromTime), lang, true)
        : L('請選日期與時間', 'Pick a date and time');
    }
    if (pickingEnd && draftFrom) {
      const startLabel = formatShortDate(draftFrom, lang);
      return L(`已選開始 ${startLabel}，再點結束日`, `Start: ${startLabel} — now pick the end`);
    }
    if (draftFrom && draftTo) {
      if (withTime) {
        return formatShortRange(
          joinDateTime(draftFrom, draftFromTime),
          joinDateTime(draftTo, draftToTime),
          lang,
          true,
        );
      }
      const rangeStr = formatShortRange(draftFrom, draftTo, lang, false);
      const count = daysBetweenInclusive(draftFrom, draftTo);
      return L(`${rangeStr} · ${count} 天`, `${rangeStr} · ${count} days`);
    }
    return L('點開始日，再點結束日', 'Pick start date, then end date');
  }, [footerHint, mode, withTime, pickingEnd, draftFrom, draftTo, draftFromTime, draftToTime, lang]);

  return (
    <Popover.Root open={open} onOpenChange={handleOpenChange}>
      <div
        className={`dp-field${variant === 'pill' ? ' is-pill' : ''}${hasValue ? ' has-val' : ''}${open ? ' is-open' : ''}${disabled ? ' is-disabled' : ''}${className ? ` ${className}` : ''}`}
      >
        <Popover.Trigger asChild>
          <button
            type="button"
            className="dp-trigger"
            aria-label={ariaLabel}
            aria-haspopup="dialog"
            aria-expanded={open}
            disabled={disabled}
            {...triggerAttrs}
          >
            <CalendarIcon clock={variant === 'pill'} />
            <span className={`dp-text${hasValue ? '' : ' is-empty'}`}>
              {displayLabel || placeholder || L('選日期', 'Pick a date')}
            </span>
          </button>
        </Popover.Trigger>
        {hasValue && clearable && !disabled && (
          <button
            type="button"
            className="dp-clear-x"
            aria-label={L('清除日期', 'Clear date')}
            onClick={e => {
              e.stopPropagation();
              handleClear();
            }}
          >
            ×
          </button>
        )}
      </div>

      <Popover.Portal>
        <Popover.Content
          className="dp-pop"
          side={side}
          align={align}
          sideOffset={6}
          collisionPadding={8}
          data-testid="date-picker-popover"
        >
          {presets === 'past' && (
            <div className="dp-presets" role="group" aria-label={L('快捷日期', 'Quick ranges')}>
              {pastPresets.map(p => (
                <button
                  key={p.key}
                  type="button"
                  data-dp-preset={p.key}
                  className={`dp-preset${activePastKey === p.key ? ' is-active' : ''}`}
                  onClick={() => applyPastPreset(p)}
                >
                  {lang === 'en' ? p.en : p.zh}
                </button>
              ))}
            </div>
          )}

          {presets === 'delegation' && (
            <div className="dp-presets" role="group" aria-label={L('快捷時間', 'Quick times')}>
              {delPresets.map(p => (
                <button
                  key={p.key}
                  type="button"
                  data-del-preset={p.key}
                  data-dp-preset={p.key}
                  disabled={p.disabled}
                  className={`dp-preset${activeDelKey === p.key ? ' is-active' : ''}`}
                  onClick={() => applyDelPreset(p)}
                >
                  {lang === 'en' ? p.en : p.zh}
                </button>
              ))}
            </div>
          )}

          <div className="dp-nav">
            <button
              type="button"
              className="dp-nav-btn"
              aria-label={L('上個月', 'Previous month')}
              onClick={() => setViewYm(v => addMonthsYm(v.year, v.month0, -1))}
            >
              ‹
            </button>
            <span className="dp-nav-title">{formatMonthTitle(viewYm.year, viewYm.month0, lang)}</span>
            <button
              type="button"
              className="dp-nav-btn"
              aria-label={L('下個月', 'Next month')}
              onClick={() => setViewYm(v => addMonthsYm(v.year, v.month0, 1))}
            >
              ›
            </button>
          </div>

          <div
            ref={gridRef}
            className="dp-grid"
            role="grid"
            aria-label={formatMonthTitle(viewYm.year, viewYm.month0, lang)}
            onKeyDown={onGridKeyDown}
            onMouseLeave={() => {
              if (pickingEnd) setHoverYmd('');
            }}
          >
            {weekdayHeaders(lang).map(w => (
              <div key={w} className="dp-wd" role="columnheader">
                {w}
              </div>
            ))}
            {cells.map(cell => {
              const dis = isDisabledDay(cell.ymd);
              const isToday = cell.ymd === today;
              const isStart = Boolean(draftFrom && cell.ymd === draftFrom);
              const isEnd = Boolean(draftTo && cell.ymd === draftTo);
              const isSel = mode === 'single' ? isStart : isStart || isEnd;
              const inCommittedRange =
                mode === 'range' &&
                Boolean(draftFrom && draftTo && cell.ymd > draftFrom && cell.ymd < draftTo);
              const inHoverRange =
                mode === 'range' &&
                pickingEnd &&
                Boolean(hoverStart && hoverEnd && cell.ymd >= hoverStart && cell.ymd <= hoverEnd);
              const isHoverTarget = mode === 'range' && pickingEnd && hoverYmd === cell.ymd && !isStart;

              const wrapCls = [
                'dp-cell-wrap',
                inCommittedRange ? 'is-in-range' : '',
                mode === 'range' && draftFrom && draftTo && isStart ? 'is-range-start' : '',
                mode === 'range' && draftFrom && draftTo && isEnd ? 'is-range-end' : '',
                inHoverRange ? 'is-hover-range' : '',
                inHoverRange && cell.ymd === hoverStart ? 'is-hover-start' : '',
                inHoverRange && cell.ymd === hoverEnd ? 'is-hover-end' : '',
              ]
                .filter(Boolean)
                .join(' ');

              const dayCls = [
                'dp-day',
                !cell.inMonth ? 'is-out' : '',
                isToday ? 'is-today' : '',
                isSel ? 'is-sel' : '',
                isHoverTarget ? 'is-hover-target' : '',
              ]
                .filter(Boolean)
                .join(' ');

              return (
                <div key={cell.ymd} className={wrapCls} role="gridcell">
                  <button
                    type="button"
                    data-ymd={cell.ymd}
                    className={dayCls}
                    disabled={dis}
                    tabIndex={focusedYmd === cell.ymd ? 0 : -1}
                    aria-pressed={isSel}
                    aria-current={isToday ? 'date' : undefined}
                    onFocus={() => setFocusedYmd(cell.ymd)}
                    onMouseEnter={() => {
                      if (pickingEnd && !dis) setHoverYmd(cell.ymd);
                    }}
                    onClick={() => clickDay(cell.ymd)}
                  >
                    {cell.day}
                  </button>
                </div>
              );
            })}
          </div>

          {withTime && (
            <div className="dp-times">
              <div className="dp-time-row">
                <span className="dp-time-lbl">
                  {mode === 'range' ? L('開始', 'From') : L('時間', 'Time')}
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  className="dp-time-in"
                  data-dp-time="from"
                  aria-label={mode === 'range' ? L('開始時間', 'Start time') : L('時間', 'Time')}
                  value={draftFromTime}
                  maxLength={5}
                  onChange={e => setDraftFromTime(e.target.value)}
                  onBlur={() => setDraftFromTime(t => normalizeTime(t, '00:00'))}
                />
                <div className="dp-time-pills">
                  {TIME_QUICK.map(q => (
                    <button
                      key={q}
                      type="button"
                      className={`dp-time-pill${draftFromTime === q ? ' is-active' : ''}`}
                      onClick={() => setDraftFromTime(q)}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>

              {mode === 'range' && (
                <div className="dp-time-row">
                  <span className="dp-time-lbl">{L('結束', 'To')}</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    className="dp-time-in"
                    data-dp-time="to"
                    aria-label={L('結束時間', 'End time')}
                    value={draftToTime}
                    maxLength={5}
                    onChange={e => setDraftToTime(e.target.value)}
                    onBlur={() => setDraftToTime(t => normalizeTime(t, '23:59'))}
                  />
                  <div className="dp-time-pills">
                    {TIME_QUICK.map(q => (
                      <button
                        key={q}
                        type="button"
                        className={`dp-time-pill${draftToTime === q ? ' is-active' : ''}`}
                        onClick={() => setDraftToTime(q)}
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="dp-foot">
            <div className="dp-foot-left">
              {clearable && (
                <button type="button" className="dp-foot-clear" onClick={handleClear}>
                  {L('清除', 'Clear')}
                </button>
              )}
              <span className="dp-foot-info">{footSummary}</span>
            </div>
            {withTime && (
              <button type="button" className="btn small primary" data-dp-done="" onClick={commitWithTime}>
                {L('完成', 'Done')}
              </button>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
