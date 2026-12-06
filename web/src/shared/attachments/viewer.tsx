// 看大圖：左右鍵切換、Esc 關閉
import * as Dialog from '@radix-ui/react-dialog';
import { useState } from 'react';
import { L, t } from '../i18n';
import { extOf, fileIcon, isImage } from './logic';

export interface ViewerItem {
  name: string;
  url: string;
  sub?: string;
}
interface Props {
  items: ViewerItem[];
  start?: number;
  onClose: () => void;
}

export function Viewer({ items, start = 0, onClose }: Props) {
  const [index, setIndex] = useState(start);
  const item = items[index] ?? items[0];
  const many = items.length > 1;
  if (!item) return null;
  const go = (step: number) => setIndex(i => (i + step + items.length) % items.length);
  return (
    <Dialog.Root open onOpenChange={open => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Content
          className="viewer"
          aria-describedby={undefined}
          aria-modal="true"
          onKeyDown={e => {
            if (many && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) go(e.key === 'ArrowLeft' ? -1 : 1);
          }}
        >
          <div className="vw-top">
            <Dialog.Title className="vw-title">
              {many && `${index + 1} / ${items.length} · `}
              {item.name}
              {item.sub && ` · ${item.sub}`}
            </Dialog.Title>
            <span className="grow" />
            <button
              type="button"
              className="btn icon vw-x"
              aria-label={t('關閉')}
              title={t('關閉')}
              onClick={onClose}
            >
              ✕
            </button>
          </div>
          <div className="vw-stage" onClick={e => e.target === e.currentTarget && onClose()}>
            {many && (
              <button type="button" className="vw-nav prev" aria-label={t('上一張')} onClick={() => go(-1)}>
                ‹
              </button>
            )}
            {isImage(item) && item.url ? (
              <img className="vw-img" src={item.url} alt={item.name} />
            ) : (
              <div className="vw-file">
                <span aria-hidden="true">{fileIcon(extOf(item.name))}</span>
                <b>{item.name}</b>
                <span className="small">{t('不是圖片，按「下載」打開')}</span>
              </div>
            )}
            {many && (
              <button type="button" className="vw-nav next" aria-label={t('下一張')} onClick={() => go(1)}>
                ›
              </button>
            )}
          </div>
          <p className="vw-hint">
            <span className="k-desk">
              {many ? t('← → 鍵或左右滑動切換 · Esc 關閉') : L('Esc 關閉', 'Esc to close')}
            </span>
            <span className="k-mob">{many ? t('左右滑動或點縮圖切換') : t('按右上 ✕ 關閉')}</span>
          </p>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
