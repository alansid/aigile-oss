// 按外面只收下拉；Esc 先收下拉、再收那一列（彈窗或卡片開著時不搶）
import { useEffect } from 'react';
import { getWorkState, setWorkState } from '../../work/store';

const focus = (selector: string) => document.querySelector<HTMLElement>(selector)?.focus();
const OVERLAY = '#modal-root .modal, .modal, .confirm-root, #card-drawer';

function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('.dp-pop')) return;
  const { wfOpen, fltOpen } = getWorkState();
  if (wfOpen) {
    e.preventDefault();
    e.stopPropagation();
    setWorkState({ wfOpen: '' });
    focus(`[data-wf-open="${wfOpen}"]`);
  } else if (fltOpen && !document.querySelector(OVERLAY)) {
    e.preventDefault();
    setWorkState({ fltOpen: false });
    focus('[data-tb-filter], [data-flt-toggle]');
  }
}

function onClick(e: MouseEvent) {
  if (!getWorkState().wfOpen) return;
  // 用事件路徑判斷：按到的節點可能在重畫後已經不在畫面上（也放行 DatePicker Portal）
  const inside = e.composedPath().some(x => x instanceof Element && x.matches('.wf-dd, .dp-pop'));
  if (!inside) setWorkState({ wfOpen: '' });
}

export function useFilterDismiss() {
  useEffect(() => {
    document.addEventListener('keydown', onKey);
    document.addEventListener('click', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onClick);
    };
  }, []);
}
