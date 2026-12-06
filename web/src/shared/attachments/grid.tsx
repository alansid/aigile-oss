// 嵌在輸入框裡的附件格（縮圖在文字框上面）與 📎 鈕
import { useState, type ReactNode } from 'react';
import { t } from '../i18n';
import { extOf, fileIcon, fmtBytes, isImage, MAX_FILES } from './logic';
import { pickFiles, removeFile, useAttachments, type Attachment } from './store';
import { Viewer } from './viewer';

function Cell({
  item,
  index,
  busy,
  onView,
  onRemove,
}: {
  item: Attachment;
  index: number;
  busy: boolean;
  onView: () => void;
  onRemove: () => void;
}) {
  const n = index + 1;
  const remove = t(`拿掉第 ${n} 張：${item.file.name}`);
  return (
    <figure className={item.problem ? 'up-cell bad' : 'up-cell'}>
      <button
        type="button"
        className="up-th"
        data-up-view={index}
        aria-label={t(`放大看第 ${n} 張：${item.file.name}`)}
        onClick={onView}
      >
        {item.url ? (
          <img alt="" src={item.url} />
        ) : (
          <span className="up-ico" aria-hidden="true">
            {fileIcon(extOf(item.file.name))}
          </span>
        )}
        {item.problem && (
          <span className="up-bad">
            <b>{t(item.problem)}</b>
          </span>
        )}
      </button>
      <button
        type="button"
        className="btn icon up-rm"
        data-up-rm={index}
        aria-label={remove}
        title={remove}
        disabled={busy}
        onClick={onRemove}
      >
        ×
      </button>
      <figcaption>
        <span className="up-fn">
          {n}. {item.file.name}
        </span>
        <span className="muted">{fmtBytes(item.file.size)}</span>
      </figcaption>
    </figure>
  );
}

/** note＝格子下面的說明（群組輸入框放保存時間） */
export function AttachmentGrid({ itemKey, note }: { itemKey: string; note?: ReactNode }) {
  const { items, limit, busy } = useAttachments(itemKey);
  const [viewing, setViewing] = useState<number | null>(null);
  const images = items.every(x => isImage(x.file));
  return (
    <div className="att-grid" data-att-grid={itemKey}>
      {items.length > 0 && (
        <section className="up-multi" aria-label={t('要附上的截圖')}>
          <div className="up-mh">
            <span className="att-count">
              <b>{images ? t(`${items.length} 張`) : t(`${items.length} 個`)}</b>
              <span className="muted small">
                {images
                  ? t(`（最多 ${MAX_FILES} 張，每張 2 MB 以內）`)
                  : t(`（最多 ${MAX_FILES} 個，每個 2 MB 以內）`)}
              </span>
            </span>
            <span className="muted small up-tip">{t('點縮圖可放大檢查')}</span>
          </div>
          <div className="up-grid">
            {items.map((item, i) => (
              <Cell
                key={item.file.name}
                item={item}
                index={i}
                busy={busy}
                onView={() => setViewing(i)}
                onRemove={() => removeFile(itemKey, i)}
              />
            ))}
            {items.length < MAX_FILES && (
              <button
                type="button"
                className="btn add up-add"
                disabled={busy}
                onClick={() => pickFiles(itemKey)}
              >
                <b aria-hidden="true">＋</b>
                <span>{images ? t('再加一張') : t('再加一個')}</span>
                <span className="muted small">
                  <span className="k-desk">{t('或直接 Ctrl+V 貼上')}</span>
                  <span className="k-mob">{t('從相簿或檔案選')}</span>
                </span>
              </button>
            )}
          </div>
          {limit && (
            <p className="up-limit small" role="status">
              {limit}
            </p>
          )}
          {note}
        </section>
      )}
      {viewing !== null && (
        <Viewer
          start={viewing}
          items={items.map(x => ({
            name: x.file.name,
            url: x.url,
            sub: fmtBytes(x.file.size) + (x.problem ? ` · ${t(x.problem)}` : ''),
          }))}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  );
}

export function AttachmentButton({ itemKey, disabled }: { itemKey: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      className="btn attach att-pick"
      data-att-pick={itemKey}
      aria-label={t('附加截圖或檔案')}
      title={t(`附加截圖或檔案（最多 ${MAX_FILES} 張）`)}
      disabled={disabled}
      onClick={() => pickFiles(itemKey)}
    >
      📎
    </button>
  );
}

/** 輸入框底列的提示；手機沒有 Ctrl+V，換成短句 */
export function AttachmentHint({ desk }: { desk: string }) {
  return (
    <span className="att-hint muted small">
      <span className="k-desk">{desk}</span>
      <span className="k-mob">{t('可附截圖')}</span>
    </span>
  );
}
