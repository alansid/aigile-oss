// 篩選的按鈕、搜尋框、已套用標籤
import { L, t } from '../../../../shared/i18n';
import { useWork } from '../../work/context';
import { clearAllFilters, clearFilter, setFilters, setWorkState } from '../../work/store';
import { useChips } from './use-chips';
import { SearchInput } from '../../../../shared/ui/search-input';

const FilterIcon = () => (
  <svg
    className="flt-ico"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M2 3h12L9.5 8.5V13l-3-1.5V8.5L2 3z" />
  </svg>
);

/** top＝上方列那顆；沒帶是窄版頁面裡那顆 */
export function FilterButton({ top = false }: { top?: boolean }) {
  const { state } = useWork();
  const n = useChips().reduce((sum, chip) => sum + chip.count, 0);
  const arrow = state.fltOpen ? '▴' : '▾';
  const base = top ? 'tb-filter-btn' : 'btn m-flt-btn';
  return (
    <button
      type="button"
      className={n ? `${base} active` : base}
      data-tb-filter={top ? true : undefined}
      data-flt-toggle={top ? undefined : true}
      aria-expanded={state.fltOpen}
      aria-controls="work-flt-drawer"
      onClick={() => setWorkState({ fltOpen: !state.fltOpen, wfOpen: '' })}
    >
      <FilterIcon />
      <span>{n ? t(`篩選 · ${n} ${arrow}`) : t(`篩選 ${arrow}`)}</span>
    </button>
  );
}

export function CardSearch({ top = false }: { top?: boolean }) {
  const { state } = useWork();
  const classes = ['flt-q', top && 'tb-card-q', state.q.trim() && 'on'].filter(Boolean).join(' ');
  return (
    <SearchInput
      id="card-q"
      className={classes}
      placeholder={t('篩選本頁：標題、下一步或編號')}
      aria-label={t('篩選本頁的卡片')}
      value={state.q}
      onValue={q => setFilters({ q })}
    />
  );
}

export function AppliedChips() {
  const { state } = useWork();
  const chips = useChips();
  const on = !state.fltOpen && chips.length > 0;
  return (
    <div id="work-flt-applied" className="flt-applied" aria-label={t('已套用篩選')} hidden={!on}>
      {on && (
        <>
          <span className="flt-app-lbl">{t('已套用')}</span>
          {chips.map(({ key, name: [zh, en], value }) => (
            <span className="flt-chip" key={key}>
              <span className="flt-chip-k">{L(`${zh}：`, `${en}: `)}</span>
              <span>{value}</span>
              <button
                type="button"
                className="flt-chip-x"
                data-flt-rm={key}
                aria-label={L(`移除 ${zh} 篩選`, `Remove ${en} filter`)}
                onClick={() => clearFilter(key)}
              >
                ×
              </button>
            </span>
          ))}
          <button type="button" className="btn small" data-flt-clear onClick={clearAllFilters}>
            {L('全部清除', 'Clear all')}
          </button>
        </>
      )}
    </div>
  );
}
