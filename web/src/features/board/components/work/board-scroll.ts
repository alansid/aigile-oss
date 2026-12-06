// 看板放不下時的「還有 N 欄」：左右兩顆，捲到底就收起（舊版 boardMore）
import { useCallback, useEffect, useLayoutEffect, useState, type RefObject } from 'react';

export interface Edges {
  left: boolean;
  right: boolean;
  hiddenLeft: number;
  hiddenRight: number;
}
const NONE: Edges = { left: false, right: false, hiddenLeft: 0, hiddenRight: 0 };

function measure(board: HTMLElement): Edges {
  const cols = [...board.children].filter(x => x.classList.contains('bcol'));
  const r = board.getBoundingClientRect();
  return {
    // 被切到一部分也算
    hiddenRight: cols.filter(c => c.getBoundingClientRect().right > r.right + 2).length,
    hiddenLeft: cols.filter(c => c.getBoundingClientRect().left < r.left - 2).length,
    right: board.scrollLeft + board.clientWidth < board.scrollWidth - 4,
    left: board.scrollLeft > 4,
  };
}

export function useBoardEdges(ref: RefObject<HTMLDivElement | null>, wide: boolean) {
  const [edges, setEdges] = useState(NONE);
  const update = useCallback(() => {
    if (!ref.current || !wide) return;
    const next = measure(ref.current);
    setEdges(old => ((Object.keys(next) as (keyof Edges)[]).every(k => old[k] === next[k]) ? old : next));
  }, [ref, wide]);
  useLayoutEffect(update); // 欄位或卡片變了重量一次；沒變就不重畫
  useEffect(() => {
    const board = ref.current;
    board?.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update, { passive: true });
    return () => {
      board?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [ref, update]);
  return wide ? edges : NONE;
}
