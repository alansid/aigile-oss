// 檔案拖放上傳（舊版 setDropZone）：拖檔進區塊就顯示提示框、放開把檔案交給 onFiles
import { useState, type DragEvent } from 'react';

const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types?.includes('Files');

/** 在元件最上層呼叫（Hook 不能放在提早 return 之後）；之後用 bind 取得要展開到區塊上的屬性 */
export function useFileDrop() {
  const [over, setOver] = useState(false);
  return {
    bind(onFiles: (files: File[]) => void, hint: string, canDrop = true) {
      return {
        className: `drop-target${over ? ' drop-over' : ''}`,
        'data-drop-hint': hint,
        onDragOver(e: DragEvent<HTMLElement>) {
          if (!canDrop || !hasFiles(e)) return;
          e.preventDefault();
          setOver(true);
        },
        onDragLeave(e: DragEvent<HTMLElement>) {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
        },
        onDrop(e: DragEvent<HTMLElement>) {
          setOver(false);
          if (!canDrop || !e.dataTransfer?.files?.length) return;
          e.preventDefault();
          onFiles([...e.dataTransfer.files]);
        },
      };
    },
  };
}

/** 全域防跳走：檔案拖到非上傳區時，瀏覽器不會跳去開那個檔案（只攔 Files，不動看板卡片拖曳） */
export function blockFileNavigation() {
  const stop = (e: Event) => {
    if ((e as unknown as DragEvent).dataTransfer?.types?.includes('Files')) e.preventDefault();
  };
  window.addEventListener('dragover', stop);
  window.addEventListener('drop', stop);
}
