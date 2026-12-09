// 看板拖曳（桌面）。靠近看板、欄、頁面邊緣自動捲動，才拖得到畫面外的地方
import { useRef, useState, type DragEvent } from 'react';
import { NOTE_TYPE, isClosedStatus } from '../../../../shared/cards';
import { L } from '../../../../shared/i18n';
import { toast } from '../../../../shared/ui/toast';
import { useWork } from '../../work/context';
import { columnOfCard, type BoardColumn } from '../../work/logic';
import { useBoardWrites } from '../../work/writes';

function autoScroll(e: DragEvent<HTMLElement>) {
  const board = e.currentTarget;
  const r = board.getBoundingClientRect();
  if (e.clientX < r.left + 80) board.scrollLeft -= 24;
  else if (e.clientX > r.right - 80) board.scrollLeft += 24;
  const column = (e.target as Element).closest?.('.bcol'); // 欄內自己捲：捲滑鼠所在的那一欄
  if (column && e.clientY < r.top + 50) column.scrollTop -= 16;
  else if (column && e.clientY > r.bottom - 50) column.scrollTop += 16;
  const page = board.closest('#page-work');
  if (!page) return;
  const w = page.getBoundingClientRect();
  if (e.clientY < w.top + 40) page.scrollTop -= 16;
  else if (e.clientY > w.bottom - 40) page.scrollTop += 16;
}

const columnKey = (target: EventTarget) =>
  (target as Element).closest?.<HTMLElement>('.bcol')?.dataset.boardColumn;

export function useBoardDrag(
  columns: BoardColumn[],
  openCard: (cardId: string) => void,
  openFlow: (cardId: string, close: boolean) => void,
) {
  const { cache, readOnly } = useWork();
  const writes = useBoardWrites();
  const dragging = useRef('');
  const [over, setOver] = useState('');

  const handlers = {
    onDragStart(e: DragEvent<HTMLElement>) {
      const tile = (e.target as Element).closest?.<HTMLElement>('.ctile');
      if (!tile?.dataset.card) return;
      dragging.current = tile.dataset.card;
      e.dataTransfer.setData('text/plain', tile.dataset.card);
      e.dataTransfer.effectAllowed = 'move';
      tile.classList.add('dragging');
    },
    onDragEnd(e: DragEvent<HTMLElement>) {
      (e.target as Element).classList.remove('dragging');
      dragging.current = '';
      setOver('');
    },
    onDragOver(e: DragEvent<HTMLElement>) {
      if (!dragging.current) return;
      autoScroll(e);
      const key = columnKey(e.target);
      if (!key) return;
      e.preventDefault();
      setOver(key);
    },
    onDrop(e: DragEvent<HTMLElement>) {
      const column = columns.find(c => c.key === columnKey(e.target));
      if (!column) return;
      e.preventDefault();
      setOver('');
      const card = cache.byId[e.dataTransfer.getData('text/plain')];
      if (card && !readOnly) {
        if (card.type === NOTE_TYPE && !isClosedStatus(column.category)) {
          // 備忘固定放在第一個待辦欄，只有結案、封存能搬走
          if (columnOfCard(columns, card) !== column)
            toast(L('備忘只能拖到「已完成」或「已封存」', 'Notes can only be moved to Done or Archived'));
        } else if (card.flow) openFlow(card.cardId, column.category === '已完成');
        else void writes.drop(card, column, openCard);
      }
    },
  };
  return { over, handlers };
}
