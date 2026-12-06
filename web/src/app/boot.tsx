import { t } from '../shared/i18n';
import { groupName } from '../shared/ui/group-name';

export function Boot({ error }: { error?: string }) {
  return (
    <div id="boot" className="boot" role="status" aria-live="polite" data-testid="boot">
      <b className="boot-name" data-group-name>
        {groupName}
      </b>
      <span className="boot-line">
        {error === undefined ? (
          <>
            <span className="boot-dot" aria-hidden="true" />
            {t('載入中…')}
          </>
        ) : error ? (
          <>
            <span>{t('載入失敗：')}</span>
            <code>{error}</code>{' '}
            <button type="button" className="btn small" onClick={() => location.reload()}>
              {t('重新整理')}
            </button>
          </>
        ) : (
          t('連不上伺服器，馬上重試…')
        )}
      </span>
    </div>
  );
}
