// 流程頁「審查共用設定」（收合區）：誰審、要幾位已在流程每個步驟設；這裡只剩四個全專案共用的開關。API 與值不變
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { keys } from '../../../shared/api/keys';
import { L, t } from '../../../shared/i18n';
import { toast } from '../../../shared/ui/toast';

interface Shared {
  notOwner: boolean;
  localFallback: boolean;
  diffUpload: boolean;
  humanPass: string;
}
interface ReviewData {
  canEdit: boolean;
  sharedKeys?: (keyof Shared)[];
  settings: Shared;
  /** 開了流程設定：能不能傳逐行內容改看流程裡每個程式庫自己的開關 */
  contentFromFlow?: { url: string; allowContent: boolean }[];
}

const HUMAN_PASS: [string, string, string][] = [
  ['separate', '分開按', '通過後再按一次「同意 commit」（預設）'],
  ['combined', '一起算', '通過就等於同意 commit'],
];
export const REVIEW_LOCK_NOTE = '固定規則：審查者不能是作者，每個專案都一樣。';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rv-row">
      <div className="rv-row-l">
        <b>{label}</b>
      </div>
      <div className="rv-row-r">{children}</div>
    </div>
  );
}

function Switch({
  name,
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  name: string;
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <>
      <div className="rv-sw-row">
        <button
          type="button"
          role="switch"
          className="rv-sw"
          data-rv-set={name}
          aria-checked={checked}
          aria-label={label}
          disabled={disabled}
          onClick={() => onChange(!checked)}
        />
        <span>{label}</span>
      </div>
      {hint && <p className="muted small">{hint}</p>}
    </>
  );
}

export function ReviewSharedFold({ projectId, editable }: { projectId: string; editable: boolean }) {
  const qc = useQueryClient();
  const path = `/api/projects/${encodeURIComponent(projectId)}/review-settings`;
  const queryKey = [...keys.projects(), projectId, 'review-settings'];
  const q = useQuery({ queryKey, queryFn: () => api<ReviewData>(path) });
  const [draft, setDraft] = useState<Shared | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const data = q.data;
  if (!data) return null;
  const canEdit = editable && data.canEdit;
  const cur = draft ?? data.settings;
  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(data.settings);
  const set = <K extends keyof Shared>(key: K, value: Shared[K]) => setDraft({ ...cur, [key]: value });

  async function save() {
    if (!draft) return;
    setSaving(true);
    setError('');
    try {
      const keysToSave = data!.sharedKeys ?? ['notOwner', 'localFallback', 'diffUpload', 'humanPass'];
      const body: Record<string, unknown> = Object.fromEntries(keysToSave.map(k => [k, draft[k]]));
      if (data!.contentFromFlow) delete body.diffUpload; // 這項由流程設定的程式庫決定
      await api(path, { method: 'PUT', body });
      await qc.invalidateQueries({ queryKey });
      setDraft(null);
      toast(L('已存審查共用設定', 'Shared review settings saved'));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <details className="np-adv" data-testid="review-shared">
      <summary>{L('審查共用設定', 'Shared review settings')}</summary>
      <div className="rv-set stack">
        <p className="muted small">
          {L(
            '要不要審、誰審、要幾位，在流程每個步驟的審查設定。這裡是全專案共用的四項。',
            'Whether to review, who and how many are set on each workflow step. These four apply to the whole project.',
          )}
        </p>
        <Row label={t('作者的負責人')}>
          <Switch
            name="notOwner"
            label={t('不能審自己 AI 寫的')}
            hint={t('多人團隊用：小明的 AI 寫的，要小華或小華的 AI 審。')}
            checked={cur.notOwner}
            disabled={!canEdit}
            onChange={v => set('notOwner', v)}
          />
        </Row>
        <p className="rv-lock">🔒 {t(REVIEW_LOCK_NOTE)}</p>
        <Row label={t('本機補傳')}>
          <Switch
            name="localFallback"
            label={t('允許 Git 主機找不到版本時由送審工具補傳')}
            checked={cur.localFallback}
            disabled={!canEdit}
            onChange={v => set('localFallback', v)}
          />
        </Row>
        <Row label={t('送審附 diff')}>
          {data.contentFromFlow ? (
            <div data-rv-content-flow>
              <p className="muted small">
                {L(
                  '由流程設定決定：每個程式庫各自設「可傳程式內容」，這裡不用再設。',
                  'Set per repository in the workflow settings ("Allow code content"); nothing to set here.',
                )}
              </p>
              <ul className="muted small">
                {data.contentFromFlow.map(r => (
                  <li key={r.url}>
                    {r.url}：
                    {r.allowContent
                      ? L('可以傳逐行內容', 'line-by-line content allowed')
                      : L('只列檔名與行數', 'file names and line counts only')}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <Switch
              name="diffUpload"
              label={t('允許送審時附 diff 檔')}
              checked={cur.diffUpload}
              disabled={!canEdit}
              onChange={v => set('diffUpload', v)}
            />
          )}
        </Row>
        <Row label={t('人審通過時')}>
          <div className="rv-differ" role="radiogroup" aria-label={t('人審通過時')}>
            {HUMAN_PASS.map(([v, title, desc]) => (
              <button
                key={v}
                type="button"
                role="radio"
                className="rv-opt"
                data-rv-set="humanPass"
                aria-checked={cur.humanPass === v}
                disabled={!canEdit}
                onClick={() => set('humanPass', v)}
              >
                <span>
                  <b>{t(title)}</b> <span className="muted small">{t(desc)}</span>
                </span>
              </button>
            ))}
          </div>
        </Row>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {canEdit && dirty && (
          <div className="row">
            <button type="button" className="btn" disabled={saving} onClick={() => setDraft(null)}>
              {t('取消')}
            </button>
            <button
              type="button"
              className="btn primary"
              data-settings-save=""
              disabled={saving}
              onClick={() => void save()}
            >
              {saving ? t('儲存中…') : t('儲存')}
            </button>
          </div>
        )}
      </div>
    </details>
  );
}
