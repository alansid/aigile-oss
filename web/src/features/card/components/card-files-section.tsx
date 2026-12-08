// 卡片抽屜的附件區（.card-files：圖片縮圖格＋燈箱、一般檔案下載列）
import { useQueryClient } from '@tanstack/react-query';
import { ImageLink } from '../../../shared/attachments/image-link';
import { api } from '../../../shared/api/api';
import { keys } from '../../../shared/api/keys';
import { store, TOKEN_KEY, workspaceHeaders } from '../../../shared/auth/store';
import { L, t } from '../../../shared/i18n';
import { toast } from '../../../shared/ui/toast';
import type { CardAttachment, CardDetail } from '../types';

export async function downloadCardFile(f: Pick<CardAttachment, 'downloadUrl' | 'name'>) {
  const token = store.get(TOKEN_KEY);
  const res = await fetch(f.downloadUrl, {
    headers: {
      ...workspaceHeaders(),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!res.ok) return;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = f.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function CardFilesSection({ card }: { card: CardDetail }) {
  const qc = useQueryClient();
  const files = card.attachments ?? [];

  const images = files.filter(f => ['png', 'jpg', 'jpeg', 'webp'].includes((f.ext || '').toLowerCase()));
  const others = files.filter(f => !images.includes(f));

  if (!files.length) return null;

  async function removeFile(f: CardAttachment) {
    try {
      await api(`/api/projects/${encodeURIComponent(card.project)}/docs/${encodeURIComponent(f.docId)}`, {
        method: 'DELETE',
      });
      await qc.invalidateQueries({ queryKey: keys.cardDetail(card.cardId) });
      toast(L('已刪除附件', 'Attachment removed'));
    } catch (err) {
      toast((err as Error).message);
    }
  }

  return (
    <section className="card-files">
      <header>
        <h3>
          {L('附件', 'Attachments')} {files.length}
        </h3>
      </header>
      {images.length > 0 && (
        <div className="card-image-grid">
          {images.map(f => (
            <div key={f.docId}>
              <ImageLink src={f.downloadUrl} name={f.name} className="fg-cell card-image-link">
                <span data-nt>{f.name}</span>
              </ImageLink>
              <button
                type="button"
                className="btn small danger-outline"
                data-remove={f.docId}
                onClick={() => void removeFile(f)}
              >
                {t('刪除')}
              </button>
            </div>
          ))}
        </div>
      )}
      {others.map(f => (
        <div key={f.docId} className="card-file-row">
          <b>{f.ext.toUpperCase()}</b>
          <button
            type="button"
            className="link"
            data-card-download={f.docId}
            data-nt
            onClick={() => void downloadCardFile(f)}
          >
            {f.name}
          </button>
          <small>
            {Math.ceil((f.size || 0) / 1024)} KB · {f.uploader?.name || ''}
          </small>
        </div>
      ))}
    </section>
  );
}
