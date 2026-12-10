import { useState } from 'react';
import { getToken } from '../../../shared/auth/session';
import { workspaceId } from '../../../shared/auth/store';
import { L, t } from '../../../shared/i18n';
import { Modal } from '../../../shared/ui/modal';
import { extOfFile, fmtBytes, validateDocFile } from '../logic';

interface FileUploadStatus {
  file: File;
  problem: string;
  state: 'ready' | 'uploading' | 'done' | 'error';
  message: string;
}

export function UploadDocsModal({
  projectId,
  projectName,
  folderPathLabel,
  folderId,
  kb,
  maxFileBytes,
  files,
  onClose,
  onUploaded,
}: {
  projectId: string;
  projectName: string;
  folderPathLabel: string;
  folderId: string | null;
  kb: boolean;
  maxFileBytes: number;
  files: File[];
  onClose: () => void;
  onUploaded: () => void;
}) {
  const [curate, setCurate] = useState(true);
  const [rows, setRows] = useState<FileUploadStatus[]>(() =>
    files.map(f => {
      const err = validateDocFile(f, maxFileBytes);
      const problem =
        err === 'ext'
          ? L(`不允許的類型「.${extOfFile(f.name)}」`, `Unsupported type ".${extOfFile(f.name)}"`)
          : err === 'empty'
            ? L('檔案是空的', 'File is empty')
            : err === 'size'
              ? L(
                  `${fmtBytes(f.size)} 超過 ${fmtBytes(maxFileBytes)} 上限`,
                  `${fmtBytes(f.size)} exceeds ${fmtBytes(maxFileBytes)} limit`,
                )
              : '';
      return {
        file: f,
        problem,
        state: problem ? 'error' : 'ready',
        message: problem ? `✗ ${problem}` : L('等待上傳', 'Waiting'),
      };
    }),
  );
  const [started, setStarted] = useState(false);
  const [summary, setSummary] = useState('');

  const okCount = rows.filter(r => !r.problem).length;

  async function startUpload() {
    setStarted(true);
    let good = 0;
    let bad = 0;
    const token = getToken();
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    // 伺服器只認 X-Aigile-Workspace；送別的名字會落回自己的主工作區
    if (workspaceId && workspaceId !== 'default') headers['X-Aigile-Workspace'] = workspaceId;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!;
      if (row.problem) {
        bad++;
        continue;
      }
      setRows(prev =>
        prev.map((r, idx) =>
          idx === i ? { ...r, state: 'uploading', message: L('上傳中…', 'Uploading…') } : r,
        ),
      );
      try {
        const q = new URLSearchParams({ name: row.file.name });
        if (!kb && folderId) q.set('folderId', folderId);
        if (kb) q.set('kb', '1');
        if (kb && !curate) q.set('curate', '0');
        const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/docs?${q.toString()}`, {
          method: 'POST',
          headers,
          body: row.file,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
        good++;
        setRows(prev =>
          prev.map((r, idx) => (idx === i ? { ...r, state: 'done', message: L('✓ 完成', '✓ Done') } : r)),
        );
      } catch (err) {
        bad++;
        setRows(prev =>
          prev.map((r, idx) =>
            idx === i ? { ...r, state: 'error', message: `✗ ${(err as Error).message}` } : r,
          ),
        );
      }
    }
    setSummary(
      bad > 0
        ? L(`上傳完成 ${good} 個，${bad} 個沒有上傳。`, `Uploaded ${good}, ${bad} failed.`)
        : L(`上傳完成 ${good} 個。`, `Uploaded ${good}.`),
    );
    if (good > 0) onUploaded();
  }

  return (
    <Modal
      onClose={onClose}
      title={
        kb ? L('上傳到知識庫', 'Upload to knowledge base') : L('上傳到專案文件', 'Upload to project docs')
      }
    >
      <div className="stack">
        {kb && (
          <p className="muted small">
            {L(
              '放進知識庫的文件會抽字，交給整理 AI 寫成知識頁，大家和 AI 都搜得到。只想存檔的，放「專案文件」就好。',
              'Files in the knowledge base are indexed and curated by AI so everyone and AIs can search them.',
            )}
          </p>
        )}
        <p>
          {L('放到 ', 'Upload to ')}
          <b>
            {projectName} ▸ {folderPathLabel}
          </b>
          {L(`，共 ${files.length} 個檔`, `, ${files.length} files`)}
        </p>
        <ul className="up-list">
          {rows.map((x, i) => (
            <li key={i}>
              <span className="up-name">{x.file.name}</span>{' '}
              <span className="muted small">{fmtBytes(x.file.size)}</span>{' '}
              <span className={`up-st${x.state === 'done' ? ' good' : x.state === 'error' ? ' bad' : ''}`}>
                {x.message}
              </span>
            </li>
          ))}
        </ul>
        {okCount > 0 && kb && (
          <label className="declare-box kb-curate-box">
            <input
              type="checkbox"
              data-kb-curate-box=""
              checked={curate}
              disabled={started}
              onChange={e => setCurate(e.target.checked)}
            />
            <span>
              <b>{L('讓 AI 整理成知識頁', 'Let AI curate into KB pages')}</b>
              <span className="muted small">
                {L(
                  '不勾：照樣抽字，大家和 AI 都搜得到原文，只是不寫知識頁、不花整理的 token。',
                  'Unchecked: still indexed for search without creating AI-curated pages.',
                )}
              </span>
            </span>
          </label>
        )}
        {summary && (
          <p className="small" role="status">
            {summary}
          </p>
        )}
        <div className="row">
          <button type="button" className="btn" onClick={onClose}>
            {started ? L('關閉', 'Close') : t('取消')}
          </button>
          {okCount > 0 && !started && (
            <button id="up-go" type="button" className="btn primary" onClick={() => void startUpload()}>
              {L(`上傳 ${okCount} 個檔`, `Upload ${okCount} files`)}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
