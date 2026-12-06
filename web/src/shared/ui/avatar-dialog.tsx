// 更換頭像（舊版 avatarDialog）：上傳圖片並裁切，或用文字／表情符號
import { useEffect, useRef, useState, type DragEvent, type PointerEvent } from 'react';
import { api } from '../api/api';
import { L, t } from '../i18n';
import { OUT, cropGeometry, fileProblem, type CropState } from './avatar-crop';
import { Modal } from './modal';

export type AvatarResult =
  | { kind: 'img'; blob: Blob; url: string }
  | { kind: 'text'; text: string }
  | { kind: 'keep' }
  | { kind: 'ask' }
  | { kind: 'revert' };

interface Props {
  title: string;
  isAi: boolean;
  /** 沒打字時顯示的字 */
  fallback: string;
  current: { text: string; imgUrl: string | null };
  /** 「請 AI 做」按鈕的字（沒有就不放）與讀「有沒有上一張」的路徑 */
  ai?: { askLabel: string; prevPath: string };
  fileTtl: string;
  onDone: (result: AvatarResult | null) => void;
}
interface Picked extends CropState {
  img: HTMLImageElement;
}

function canvasOf(p: Picked) {
  const { source } = cropGeometry(p);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = OUT;
  canvas.getContext('2d')?.drawImage(p.img, source.x, source.y, source.size, source.size, 0, 0, OUT, OUT);
  return canvas;
}

function useImagePick() {
  const [picked, setPicked] = useState<Picked | null>(null);
  const [error, setError] = useState('');
  function load(file: File | undefined) {
    if (!file) return;
    const problem = fileProblem(file);
    if (problem) return setError(t(problem));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      if (img.width < 128 || img.height < 128) {
        URL.revokeObjectURL(url);
        return setError(t(`圖片只有 ${img.width} × ${img.height} px，至少需要 128 × 128 px。`));
      }
      setPicked({ img, w: img.width, h: img.height, zoom: 1, ox: 0, oy: 0 });
      setError('');
    };
    img.onerror = () => setError(t('圖片無法讀取，檔案可能已損毀。'));
    img.src = url;
  }
  return { picked, setPicked, error, setError, load };
}

function Cropper({ p, shape, onChange }: { p: Picked; shape: string; onChange: (p: Picked) => void }) {
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const g = cropGeometry(p);
  const move = (e: PointerEvent) => {
    const from = drag.current;
    if (!from) return;
    const next = { ...p, ox: from.ox + e.clientX - from.x, oy: from.oy + e.clientY - from.y };
    const clamped = cropGeometry(next);
    onChange({ ...next, ox: clamped.ox, oy: clamped.oy });
  };
  const end = () => void (drag.current = null);
  return (
    <div
      className="av-crop"
      onPointerDown={e => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY, ox: g.ox, oy: g.oy };
      }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <img
        src={p.img.src}
        alt=""
        draggable={false}
        style={{ width: g.W, height: g.H, left: g.left, top: g.top }}
      />
      <span className={`av-mask ${shape}`} />
    </div>
  );
}

function Previews({ shape, url, text }: { shape: string; url: string; text: string }) {
  const one = (size: string) => (
    <span
      className={`av-prev ${size} ${shape}${url ? ' img-on' : ''}`}
      style={url ? { backgroundImage: `url("${url}")` } : undefined}
    >
      {url ? '' : text}
    </span>
  );
  return (
    <div className="av-previews">
      {one('big')}
      <div className="av-small">
        {one('s32')}
        <span className="muted small">{t('訊息')}</span>
      </div>
      <div className="av-small">
        {one('s24')}
        <span className="muted small">{t('清單')}</span>
      </div>
    </div>
  );
}

export function AvatarDialog({ title, isAi, fallback, current, ai, fileTtl, onDone }: Props) {
  const shape = isAi ? 'ai' : 'human';
  const [mode, setMode] = useState<'img' | 'text'>(current.imgUrl || !current.text ? 'img' : 'text');
  const [text, setText] = useState(current.text);
  const [removed, setRemoved] = useState(false);
  const [over, setOver] = useState(false);
  const [hasPrev, setHasPrev] = useState(false);
  const { picked, setPicked, error, setError, load } = useImagePick();
  const file = useRef<HTMLInputElement>(null);
  const prevPath = ai?.prevPath;
  useEffect(() => {
    if (prevPath)
      api<{ hasPrev?: boolean }>(prevPath)
        .then(d => setHasPrev(!!d.hasPrev))
        .catch(() => {}); // 讀不到就不放「換回上一張」
  }, [prevPath]);

  const url =
    mode !== 'img'
      ? ''
      : picked
        ? canvasOf(picked).toDataURL('image/webp', 0.9)
        : (!removed && current.imgUrl) || '';
  const shown = [...(text.trim() || fallback)].slice(0, 2).join('');
  const canSave = mode !== 'img' || !!picked || (!!current.imgUrl && !removed);

  function save() {
    if (mode === 'text') return onDone({ kind: 'text', text: text.trim() });
    if (!picked) return onDone({ kind: 'keep' });
    const canvas = canvasOf(picked);
    const preview = canvas.toDataURL('image/webp', 0.9);
    canvas.toBlob(blob => blob && onDone({ kind: 'img', blob, url: preview }), 'image/webp', 0.9);
  }
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    load(e.dataTransfer.files[0]);
  };

  return (
    <Modal
      title={title}
      size="narrow"
      className="confirm-root"
      onClose={() => onDone(null)}
      foot={
        <>
          <button className="btn" type="button" onClick={() => onDone(null)}>
            {t('取消')}
          </button>
          <button
            className="btn primary"
            type="button"
            data-testid="avatar-save"
            disabled={!canSave}
            onClick={save}
          >
            {t('儲存')}
          </button>
        </>
      }
    >
      <Previews shape={shape} url={url} text={shown} />
      {ai && (
        <div className="av-ai-row">
          {ai.askLabel && (
            <button type="button" className="btn small" onClick={() => onDone({ kind: 'ask' })}>
              {ai.askLabel}
            </button>
          )}
          {hasPrev && (
            <button type="button" className="btn small" onClick={() => onDone({ kind: 'revert' })}>
              {t('換回上一張')}
            </button>
          )}
        </div>
      )}
      <div className="seg-scope full" role="group" aria-label={t('頭像類型')}>
        {(
          [
            ['img', '上傳圖片'],
            ['text', '文字／表情符號'],
          ] as const
        ).map(([m, label]) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => {
              setMode(m);
              setError('');
            }}
          >
            {t(label)}
          </button>
        ))}
      </div>
      {mode === 'img' && (
        <div id="av-img-pane">
          <input
            type="file"
            ref={file}
            accept="image/png,image/jpeg,image/webp"
            hidden
            onChange={e => {
              load(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          {!picked && (
            <button
              type="button"
              className={`av-drop${over ? ' over' : ''}`}
              onClick={() => file.current?.click()}
              onDragOver={e => {
                e.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={drop}
            >
              <b>{t('拖曳圖片到這裡，或點一下選擇檔案')}</b>
              <span className="muted small">{t('png、jpg、webp · 5 MB 以內 · 至少 128 × 128 px')}</span>
            </button>
          )}
          {picked && (
            <div className="av-crop-wrap">
              <Cropper p={picked} shape={shape} onChange={setPicked} />
              <span className="muted small">{t('拖曳圖片調整位置')}</span>
              <label className="av-zoom">
                {t('縮放')}
                <input
                  type="range"
                  min="1"
                  max="3"
                  step="0.01"
                  value={picked.zoom}
                  onChange={e => {
                    const next = { ...picked, zoom: Number(e.target.value) };
                    const g = cropGeometry(next);
                    setPicked({ ...next, ox: g.ox, oy: g.oy });
                  }}
                />
              </label>
              <button type="button" className="btn small" onClick={() => file.current?.click()}>
                {t('重新選擇')}
              </button>
            </div>
          )}
          {error && (
            <div className="warn-box red" role="alert">
              {error}
            </div>
          )}
          {current.imgUrl && !removed && !picked && (
            <button
              type="button"
              className="btn small danger-outline"
              onClick={() => {
                setRemoved(true);
                setMode('text');
              }}
            >
              {t('移除圖片，改回文字頭像')}
            </button>
          )}
        </div>
      )}
      {mode === 'text' && (
        <label>
          {t('頭像文字')}
          <input
            maxLength={16}
            value={text}
            placeholder={t(`留白＝${fallback}`)}
            onChange={e => setText(e.target.value)}
          />
          <span className="field-hint">{t('最多 2 個字，可用表情符號。')}</span>
        </label>
      )}
      <p className="muted small">
        {L(
          `頭像會裁成正方形、縮成 256 × 256 px 後儲存，不會像訊息附件在 ${fileTtl}後刪除。請勿使用含客戶個資的圖片。`,
          `The avatar is cropped to a square and resized to 256 × 256 px before saving; unlike message attachments, it is not deleted after ${fileTtl}. Do not use images containing customers' personal data.`,
        )}
      </p>
    </Modal>
  );
}
