import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../../shared/api/api';
import { keys } from '../../../shared/api/keys';
import { getToken } from '../../../shared/auth/session';
import { L, t } from '../../../shared/i18n';
import { ttlLabel } from '../../../shared/ui/file-ttl';

interface Retention {
  hours: number;
  defaultHours: number;
  workspaceHours?: number | null;
  choices: number[];
}

export function AttachmentRetentionSettings({ platform = false }: { platform?: boolean }) {
  const qc = useQueryClient();
  const path = platform ? '/api/platform/settings' : '/api/file-ttl';
  const query = useQuery({
    queryKey: ['admin', 'retention', path],
    queryFn: async () =>
      platform
        ? (await api<{ fileTtl: Retention }>(path)).fileTtl
        : api<Retention>(path, { explicitWorkspace: true }),
  });
  const [choice, setChoice] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');
  const cfg = query.data;
  const value = choice ?? String(platform ? (cfg?.hours ?? '') : (cfg?.workspaceHours ?? ''));
  const label = platform ? L('平台預設', 'Platform default') : L('這個工作區', 'This workspace');

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setStatus('');
    const hours = value ? Number(value) : null;
    try {
      await api(path, {
        method: 'PUT',
        explicitWorkspace: !platform,
        body: platform ? { fileTtlHours: hours } : { hours },
      });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['admin', 'retention'] }),
        qc.invalidateQueries({ queryKey: ['admin', 'audit-bundle'] }),
        qc.invalidateQueries({ queryKey: keys.me(getToken()) }),
      ]);
      setChoice(undefined);
      setStatus(L('已儲存', 'Saved'));
    } catch (err) {
      setStatus((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (query.isError) {
    if (platform && query.error instanceof ApiError && query.error.status === 403) return null;
    return <p className="error">{query.error.message}</p>;
  }
  if (!cfg) return <p className="muted">{t('載入中…')}</p>;

  return (
    <form
      className="row wrap"
      onSubmit={e => void save(e)}
      data-platform-retention={platform ? '' : undefined}
      data-workspace-retention={platform ? undefined : ''}
    >
      <label>
        {label}{' '}
        <select
          data-retention-hours=""
          value={value}
          disabled={saving}
          onChange={e => {
            setChoice(e.target.value);
            setStatus('');
          }}
        >
          {!platform && (
            <option value="">
              {Number.isFinite(cfg.defaultHours)
                ? L(
                    `跟平台預設（${ttlLabel(cfg.defaultHours)}）`,
                    `Use platform default (${ttlLabel(cfg.defaultHours)})`,
                  )
                : L('讀取失敗', 'Load failed')}
            </option>
          )}
          {cfg.choices.map(hours => (
            <option key={hours} value={hours}>
              {ttlLabel(hours)}
            </option>
          ))}
        </select>
      </label>
      <button className="btn small" type="submit" disabled={saving} data-save-retention="">
        {L('儲存', 'Save')}
      </button>
      <span role="status">{status}</span>
    </form>
  );
}
