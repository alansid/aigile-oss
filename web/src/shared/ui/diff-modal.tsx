// 送審附的 diff 檔：直接在網頁看，可下載（舊版 openReviewDiff）
import { useQuery } from '@tanstack/react-query';
import { workspaceHeaders } from '../auth/store';
import { getToken } from '../auth/session';
import { L, t } from '../i18n';
import { Modal } from './modal';

async function readDiff(path: string) {
  const response = await fetch(path, {
    headers: { ...workspaceHeaders(), Authorization: `Bearer ${getToken()}` },
  });
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(data.error?.message || `HTTP ${response.status}`);
  }
  return response.text();
}

export function DiffModal({ project, docId, onClose }: Props) {
  const path = `/api/projects/${encodeURIComponent(project)}/docs/${encodeURIComponent(docId)}`;
  const diff = useQuery({ queryKey: ['review-diff', path], queryFn: () => readDiff(path), retry: false });
  function download() {
    const url = URL.createObjectURL(new Blob([diff.data ?? ''], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${docId}.diff`;
    link.click();
    URL.revokeObjectURL(url);
  }
  return (
    <Modal
      title={t('diff 內容')}
      size="wide"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('關閉')}
          </button>
          <button type="button" className="btn" disabled={!diff.data} onClick={download}>
            {t('下載')}
          </button>
        </>
      }
    >
      {diff.isPending && <p className="muted small">{t('載入中…')}</p>}
      {diff.error && (
        <p className="error" role="alert">
          {L('無法開啟 diff：', 'Could not open the diff: ')}
          {diff.error.message}
        </p>
      )}
      {diff.data !== undefined && <pre className="sk-pre rv-diff-pre">{diff.data}</pre>}
    </Modal>
  );
}
interface Props {
  project: string;
  docId: string;
  onClose: () => void;
}
