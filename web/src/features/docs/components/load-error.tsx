import { L } from '../../../shared/i18n';

export function LoadError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  return (
    <div className="files-load-error" role="alert">
      <span className="error">{error.message}</span>
      <button type="button" className="btn small" data-load-retry="" onClick={onRetry}>
        {L('重試', 'Retry')}
      </button>
    </div>
  );
}
