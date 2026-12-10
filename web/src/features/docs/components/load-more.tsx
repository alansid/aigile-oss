import { L, t } from '../../../shared/i18n';

export function LoadMore({
  shown,
  total,
  busy,
  onMore,
}: {
  shown: number;
  total: number;
  busy: boolean;
  onMore: () => void;
}) {
  return (
    <div className="files-load-more">
      <button type="button" className="btn small" data-load-more="" disabled={busy} onClick={onMore}>
        {busy ? t('載入中…') : L('載入更多', 'Load more')}
      </button>
      <span className="muted small">
        {L(`已顯示 ${shown} / ${total} 份`, `Showing ${shown} of ${total}`)}
      </span>
    </div>
  );
}
