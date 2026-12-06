// 程式庫設定彈窗（openRepoEditor：程式庫網址、分支、差異來源、推分支權限）
import { useState, type FormEvent } from 'react';
import { L, t } from '../../../shared/i18n';
import { Modal } from '../../../shared/ui/modal';
import { Select } from '../../../shared/ui/select';
import { toast } from '../../../shared/ui/toast';
import { useSaveWorkflowRepos } from '../queries';
import type { WorkflowRepoConfig } from '../types';

export function RepoEditorModal({
  project,
  projectName,
  initialRepos,
  onClose,
}: {
  project: string;
  projectName: string;
  initialRepos: WorkflowRepoConfig[];
  onClose: () => void;
}) {
  const saveMutation = useSaveWorkflowRepos(project);
  const [repos, setRepos] = useState<WorkflowRepoConfig[]>(() =>
    initialRepos.length
      ? structuredClone(initialRepos)
      : [{ url: '', branch: 'main', name: '', primary: true, diffSource: 'local', allowContent: true }],
  );

  function updateRepo(index: number, patch: Partial<WorkflowRepoConfig>) {
    setRepos(prev => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }

  function addRepo() {
    setRepos(prev => [
      ...prev,
      { url: '', branch: 'main', name: '', primary: false, diffSource: 'local', allowContent: true },
    ]);
  }

  function removeRepo(index: number) {
    setRepos(prev => prev.filter((_, i) => i !== index));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const cleaned = repos
      .map(r => ({
        ...r,
        url: r.url.trim(),
        branch: (r.branch ?? '').trim(),
        name: (r.name ?? '').trim(),
      }))
      .filter(r => r.url);
    await saveMutation.mutateAsync(cleaned);
    toast(t('已儲存程式庫設定'));
    onClose();
  }

  return (
    <Modal
      title={`${L('程式庫設定', 'Repositories')} · ${projectName}`}
      size="form"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('取消')}
          </button>
          <button
            type="submit"
            form="repo-editor-form"
            className="btn primary"
            disabled={saveMutation.isPending}
          >
            {saveMutation.isPending ? t('儲存中…') : t('儲存')}
          </button>
        </>
      }
    >
      <form
        id="repo-editor-form"
        className="stack"
        data-testid="repo-editor-modal"
        onSubmit={e => void handleSubmit(e)}
      >
        {repos.map((repo, idx) => (
          <fieldset key={idx} className="stack">
            <legend className="small">
              {L('程式庫', 'Repository')} #{idx + 1}
            </legend>
            <label>
              {L('顯示名稱', 'Name')}
              <input
                value={repo.name ?? ''}
                maxLength={40}
                placeholder={L('例如：開源版', 'e.g. Open source')}
                onChange={e => updateRepo(idx, { name: e.target.value })}
              />
            </label>
            <label>
              {L('Git 網址', 'Git URL')}
              <input
                required
                spellCheck={false}
                placeholder="https://github.com/org/repo"
                value={repo.url}
                onChange={e => updateRepo(idx, { url: e.target.value })}
              />
            </label>
            <div className="two-col">
              <label>
                {L('主分支', 'Default branch')}
                <input
                  value={repo.branch ?? ''}
                  placeholder="main"
                  onChange={e => updateRepo(idx, { branch: e.target.value })}
                />
              </label>
              <label>
                {L('差異來源', 'Diff source')}
                <Select
                  label={L('差異來源', 'Diff source')}
                  value={repo.diffSource ?? 'local'}
                  options={[
                    { value: 'local', label: L('本機腳本上傳', 'Local script'), keep: true },
                    { value: 'git', label: L('Git 遠端', 'Git host'), keep: true },
                    { value: 'none', label: L('不上傳', 'None'), keep: true },
                  ]}
                  onChange={v => updateRepo(idx, { diffSource: v as 'git' | 'local' | 'none' })}
                />
              </label>
            </div>
            <div className="row">
              <label className="chk small">
                <input
                  type="checkbox"
                  checked={repo.allowContent !== false}
                  onChange={e => updateRepo(idx, { allowContent: e.target.checked })}
                />{' '}
                {L('允許顯示程式碼內容', 'Show diff lines')}
              </label>
              <label className="chk small">
                <input
                  type="checkbox"
                  checked={!!repo.canPushBranch}
                  onChange={e => updateRepo(idx, { canPushBranch: e.target.checked })}
                />{' '}
                {L('可推工作分支', 'Can push branch')}
              </label>
              {repos.length > 1 && (
                <button type="button" className="btn small danger-outline" onClick={() => removeRepo(idx)}>
                  {t('移除')}
                </button>
              )}
            </div>
          </fieldset>
        ))}

        <div>
          <button type="button" className="btn small" onClick={addRepo}>
            {L('＋ 新增程式庫', '+ Add repository')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
