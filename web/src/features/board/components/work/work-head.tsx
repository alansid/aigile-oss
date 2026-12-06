// 工作頁的標題列：電腦放在上方列（#tb-page、#tb-act），窄版在頁面裡（.work-head）
import { createPortal } from 'react-dom';
import { t } from '../../../../shared/i18n';
import { useWork } from '../../work/context';
import { openCounts } from '../../work/logic';
import { setWorkState } from '../../work/store';
import { useWide } from '../../work/use-wide';
import { CardSearch, FilterButton } from './filter-controls';

function useOpenTitle() {
  const { cache, project, shown, state, loaded } = useWork();
  if (!loaded) return '';
  const n = openCounts(cache, project, shown, state);
  return n.capped ? t(`顯示 ${n.loaded}／共 ${n.total} 張未完成`) : t(`${n.loaded} 張未完成`);
}

function ViewSwitch() {
  const { state } = useWork();
  const views = [
    ['A', t('工作總覽')],
    ['B', t('看板')],
  ] as const;
  return (
    <div className="seg-scope" role="group" aria-label={t('檢視方式')}>
      {views.map(([view, label]) => (
        <button
          key={view}
          type="button"
          data-view={view}
          aria-pressed={state.view === view}
          onClick={() => setWorkState({ view })}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function WorkHead({ onNewCard }: { onNewCard: () => void }) {
  const title = useOpenTitle();
  const wide = useWide();
  const topPage = document.getElementById('tb-page');
  const topActions = document.getElementById('tb-act');
  return (
    <>
      <div className="work-head">
        <div className="work-title">
          <h2>{t('工作')}</h2>
          <span className="muted small" data-work-open-cnt>
            {title}
          </span>
        </div>
        <ViewSwitch />
        <button className="btn primary" type="button" id="card-new" onClick={onNewCard}>
          {t('＋ 新增卡片')}
        </button>
        <FilterButton />
      </div>
      {topPage &&
        createPortal(
          <>
            {wide && <CardSearch top />}
            <span className="tb-sub" data-tb-work-count title={title}>
              {title}
            </span>
            <ViewSwitch />
            <FilterButton top />
          </>,
          topPage,
        )}
      {topActions &&
        createPortal(
          <button className="btn primary tb-card-new" type="button" data-tb-card-new onClick={onNewCard}>
            {t('＋ 新增卡片')}
          </button>,
          topActions,
        )}
    </>
  );
}
