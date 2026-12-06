// 卡片抽屜的附件區（.card-files：圖片縮圖格＋燈箱、一般檔案下載列）
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
import { keys } from '../../../shared/api/keys';
import { store, TOKEN_KEY, workspaceHeaders } from '../../../shared/auth/store';
import { L, t } from '../../../shared/i18n';
import { toast } from '../../../shared/ui/toast';
import type { CardAttachment, CardDetail } from '../types';

export function AuthImage({ src, className, alt }: { src: string; className?: string; alt: string }) {
  const [blobUrl, setBlobUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    let created = '';
    const token = store.get(TOKEN_KEY);
    fetch(src, {
      headers: {
        ...workspaceHeaders(),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    })
      .then(res => (res.ok ? res.blob() : null))
      .then(blob => {
        if (!active || !blob) return;
        created = URL.createObjectURL(blob);
        setBlobUrl(created);
      })
      .catch(() => {});

    return () => {
      active = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [src]);

  if (!blobUrl) return <img className={className} alt={alt} />;
  return <img className={className} src={blobUrl} alt={alt} />;
}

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
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  const images = files.filter(f => ['png', 'jpg', 'jpeg'].includes((f.ext || '').toLowerCase()));
  const others = files.filter(f => !images.includes(f));

  useEffect(() => {
    if (lightboxIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxIdx(null);
      else if (e.key === 'ArrowRight' && images.length > 1) {
        setLightboxIdx(i => (i === null ? null : (i + 1) % images.length));
      } else if (e.key === 'ArrowLeft' && images.length > 1) {
        setLightboxIdx(i => (i === null ? null : (i - 1 + images.length) % images.length));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxIdx, images.length]);

  if (!files.length) return null;

  async function removeFile(f: CardAttachment) {
    try {
      await api(`/api/projects/${encodeURIComponent(card.project)}/docs/${encodeURIComponent(f.docId)}`, {
        method: 'DELETE',
      });
      setLightboxIdx(null);
      await qc.invalidateQueries({ queryKey: keys.cardDetail(card.cardId) });
      toast(L('已刪除附件', 'Attachment removed'));
    } catch (err) {
      toast((err as Error).message);
    }
  }

  const modalHost = document.getElementById('modal-root') || document.body;

  return (
    <section className="card-files">
      <header>
        <h3>
          {L('附件', 'Attachments')} {files.length}
        </h3>
      </header>
      {images.length > 0 && (
        <div className="card-image-grid">
          {images.map((f, i) => (
            <button
              key={f.docId}
              type="button"
              data-card-image={i}
              hidden={i > 3}
              onClick={() => setLightboxIdx(i)}
            >
              <AuthImage src={f.downloadUrl} alt="" />
              <span data-nt>{f.name}</span>
              {i === 3 && images.length > 4 && <b>+{images.length - 3}</b>}
            </button>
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

      {lightboxIdx !== null &&
        images[lightboxIdx] &&
        createPortal(
          <div
            id="modal-root"
            className="modal-bg"
            role="dialog"
            aria-modal="true"
            onClick={() => setLightboxIdx(null)}
          >
            <div className="modal" onClick={e => e.stopPropagation()}>
              <div className="modal-head">
                <h3>{images[lightboxIdx]!.name}</h3>
                <button type="button" className="btn icon modal-x" onClick={() => setLightboxIdx(null)}>
                  ×
                </button>
              </div>
              <div className="modal-body stack">
                <AuthImage
                  className="card-file-large"
                  src={images[lightboxIdx]!.downloadUrl}
                  alt={images[lightboxIdx]!.name}
                />
                <div className="row card-file-controls">
                  <button
                    type="button"
                    className="btn small"
                    data-download={images[lightboxIdx]!.docId}
                    onClick={() => void downloadCardFile(images[lightboxIdx]!)}
                  >
                    ⬇ {t('下載')}
                  </button>
                  <button
                    type="button"
                    className="btn small danger-outline"
                    data-remove={images[lightboxIdx]!.docId}
                    onClick={() => void removeFile(images[lightboxIdx]!)}
                  >
                    {t('刪除')}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          modalHost,
        )}
    </section>
  );
}
