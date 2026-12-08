// 共用檔案拖放 Hook：顯示「放開即可附加」提示框，並安全處理子元素 dragenter/dragleave 計數
import { useRef, useState, type DragEvent } from 'react';
import { L } from '../i18n';

function hasDraggedFiles(e: DragEvent<HTMLElement>): boolean {
  const types = e.dataTransfer?.types;
  return !!types && Array.from(types).includes('Files');
}

export function useFileDrop(
  onFiles: (files: File[]) => void,
  options?: { disabled?: boolean; hint?: string },
) {
  const [dropOver, setDropOver] = useState(false);
  const depth = useRef(0);
  const disabled = !!options?.disabled;
  const hint = options?.hint ?? L('放開即可附加', 'Drop files to attach');

  return {
    dropOver,
    dropClass: dropOver ? 'drop-target drop-over' : 'drop-target',
    dropProps: {
      'data-drop-hint': hint,
      onDragEnter(e: DragEvent<HTMLElement>) {
        if (disabled || !hasDraggedFiles(e)) return;
        e.preventDefault();
        depth.current += 1;
        setDropOver(true);
      },
      onDragOver(e: DragEvent<HTMLElement>) {
        if (disabled || !hasDraggedFiles(e)) return;
        e.preventDefault();
        if (!dropOver) setDropOver(true);
      },
      onDragLeave(e: DragEvent<HTMLElement>) {
        if (!hasDraggedFiles(e) && depth.current === 0) return;
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setDropOver(false);
      },
      onDrop(e: DragEvent<HTMLElement>) {
        depth.current = 0;
        setDropOver(false);
        if (disabled || !hasDraggedFiles(e)) return;
        e.preventDefault();
        const files = [...(e.dataTransfer?.files ?? [])];
        if (files.length) onFiles(files);
      },
    },
  };
}
