import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { L, t } from '../../../shared/i18n';

const path = '/api/platform/settings';
type Policy = { recoveryDays: number };

export function PlatformRecoverySettings() {
  const query = useQuery({
    queryKey: ['admin', 'platform-recovery'],
    queryFn: () => api<Policy>(path),
  });
  const [draft, setDraft] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');
  const value = draft ?? String(query.data?.recoveryDays ?? '');

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setStatus('');
    try {
      await api<Policy>(path, { method: 'PUT', body: { recoveryDays: Number(value) } });
      await query.refetch();
      setDraft(undefined);
      setStatus(L('已儲存', 'Saved'));
    } catch (error) {
      setStatus((error as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (query.error)
    return (
      <p className="error" role="alert">
        {query.error.message}
      </p>
    );
  if (!query.data) return <p className="muted">{t('載入中…')}</p>;

  return (
    <section className="pm-card pm-pad" data-platform-recovery="">
      <form className="row wrap" onSubmit={event => void save(event)}>
        <label>
          {L('平台預設復原天數', 'Default recovery period (days)')}{' '}
          <input
            type="number"
            name="days"
            min={0}
            max={365}
            required
            value={value}
            onChange={event => setDraft(event.target.value)}
          />
        </label>
        <button type="submit" className="btn small" disabled={saving}>
          {t('儲存')}
        </button>
        <span role="status">{status}</span>
      </form>
      <p className="muted small">
        {L(
          '工作區沒另外設定時使用；0＝刪除後立即清除。',
          'Used when a workspace has no override. 0 purges immediately after deletion.',
        )}
      </p>
    </section>
  );
}
