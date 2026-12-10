// 篩選那一列：負責人、狀態、類型可勾多個，時間單選。同一欄是「或」、不同欄是「且」
import { useState } from 'react';
import { L, t } from '../../../../shared/i18n';
import { DatePicker } from '../../../../shared/ui/date-picker';
import { statusName, useWork } from '../../work/context';
import { TIME_OPTIONS, timeLabel } from '../../work/filter-text';
import { COLUMNS, parseYmd, WORK_TYPES } from '../../work/logic';
import { clearAllFilters, setFilters, setWorkState } from '../../work/store';
import { useWide } from '../../work/use-wide';
import { CardSearch } from './filter-controls';
import { useOptionCount } from './filter-options';
import { FilterOption, FilterPopup, PickAll } from './filter-popup';
import { OwnerFilter } from './owner-filter';
import { typeLabel, useChips } from './use-chips';
import { useFilterDismiss } from './use-filter-dismiss';

export function FilterDrawer() {
  const { state, loaded } = useWork();
  useFilterDismiss();
  return (
    <div id="work-flt-drawer" className="flt-drawer" aria-label={t('篩選條件')} hidden={!state.fltOpen}>
      {loaded && <Controls />}
    </div>
  );
}

function Controls() {
  const wide = useWide();
  const chips = useChips();
  return (
    <>
      {!wide && <CardSearch />}
      <OwnerFilter />
      <ChecklistFilter
        column="status"
        field="sts"
        title={L('狀態', 'Status')}
        options={COLUMNS}
        name={statusName}
      />
      <ChecklistFilter
        column="type"
        field="types"
        title={L('類型', 'Type')}
        options={WORK_TYPES}
        name={typeLabel}
      />
      <TimeFilter />
      <div className="flt-actions">
        <button
          type="button"
          className="btn small"
          data-flt-clear
          hidden={!chips.length}
          onClick={clearAllFilters}
        >
          {L('全部清除', 'Clear all')}
        </button>
        <button
          type="button"
          className="flt-hide-btn in-tb"
          data-flt-hide
          onClick={() => setWorkState({ fltOpen: false, wfOpen: '' })}
        >
          {t('收起 ▴')}
        </button>
      </div>
    </>
  );
}

interface ChecklistProps {
  column: 'status' | 'type';
  field: 'sts' | 'types';
  title: string;
  options: string[];
  name: (value: string) => string;
}

function ChecklistFilter({ column, field, title, options, name }: ChecklistProps) {
  const { state } = useWork();
  const count = useOptionCount();
  const chosen = state[field];
  return (
    <FilterPopup column={column} title={title} chosen={chosen.map(name)}>
      <div className="wf-list">
        {options.map(value => (
          <FilterOption
            key={value}
            column={column}
            value={value}
            checked={chosen.includes(value)}
            count={count(column, value)}
            onChange={on => {
              const rest = chosen.filter(x => x !== value);
              setFilters({ [field]: on ? [...rest, value] : rest });
            }}
          >
            <span>{name(value)}</span>
            {value === '已完成' && (
              <>
                {' '}
                <small>{L('最近 7 天', 'last 7 days')}</small>
              </>
            )}
          </FilterOption>
        ))}
      </div>
      <PickAll
        column={column}
        onAll={() => setFilters({ [field]: [...new Set([...chosen, ...options])] })}
        onNone={() => setFilters({ [field]: [] })}
      />
    </FilterPopup>
  );
}

function TimeFilter() {
  const { state } = useWork();
  const count = useOptionCount();
  const chosen = state.time ? [timeLabel(state, { t, L })] : [];
  // 剛選了「自訂日期」時記住原本的時間條件：面板直接打開，沒選就關掉＝回到原本的
  const [before, setBefore] = useState<{ time: string; dateFrom: string; dateTo: string } | null>(null);
  return (
    <FilterPopup column="time" title={L('時間', 'Time')} chosen={chosen}>
      <div className="wf-list">
        {TIME_OPTIONS.map(([value, label]) => (
          <FilterOption
            key={value}
            column="time"
            value={value}
            radio
            checked={state.time === value}
            count={value === 'custom' ? '' : count('time', value)}
            onChange={() => {
              if (value !== 'custom') setWorkState({ wfOpen: '' });
              const { time, dateFrom, dateTo } = state;
              setBefore(value === 'custom' ? { time, dateFrom, dateTo } : null);
              setFilters({ time: value, dateFrom: '', dateTo: '' });
            }}
          >
            <span>{t(label)}</span>
          </FilterOption>
        ))}
      </div>
      {state.time === 'custom' && (
        <DateRange
          autoOpen={!!before}
          onPicked={() => setBefore(null)}
          onDismiss={() => {
            if (before) setFilters(before);
            setBefore(null);
          }}
        />
      )}
    </FilterPopup>
  );
}

function DateRange({
  autoOpen,
  onPicked,
  onDismiss,
}: {
  autoOpen: boolean;
  onPicked: () => void;
  onDismiss: () => void;
}) {
  const { state } = useWork();
  /** 只填一邊就當同一天；填反了換回來 */
  function setRange(from: string, to: string) {
    let [a, b] = [parseYmd(from), parseYmd(to)];
    if (a && b && a > b) [a, b] = [b, a];
    setFilters({ time: 'custom', dateFrom: a || b || '', dateTo: b || a || '' });
  }
  return (
    <div className="flt-m-custom">
      <DatePicker
        mode="range"
        presets="past"
        maxDate="today"
        from={parseYmd(state.dateFrom) || ''}
        to={parseYmd(state.dateTo) || ''}
        ariaLabel={L('日期範圍', 'Date range')}
        placeholder={L('選日期', 'Pick a date')}
        side="right"
        align="start"
        triggerAttrs={{ 'data-flt-m-from': '' }}
        autoOpen={autoOpen}
        onDismiss={onDismiss}
        onRangeChange={(from, to) => {
          onPicked();
          setRange(from, to);
        }}
      />
    </div>
  );
}
