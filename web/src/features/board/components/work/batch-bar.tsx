// 看板勾了卡之後的批次操作：加到母卡、移出母卡、改狀態
import { useState } from 'react';
import { NOTE_TYPE, type Card } from '../../../../shared/cards';
import { L, t } from '../../../../shared/i18n';
import { toast } from '../../../../shared/ui/toast';
import { statusName } from '../../work/context';
import { COLUMNS } from '../../work/logic';
import { setWorkState } from '../../work/store';
import { useBoardWrites } from '../../work/writes';
import { ParentPicker } from './parent-picker';
import { StatusDialog } from './status-dialog';

export function BatchBar({ cards, human }: { cards: Card[]; human: boolean }) {
  const writes = useBoardWrites();
  const [status, setStatus] = useState('');
  const [picking, setPicking] = useState(false);
  const n = cards.length;
  // 備忘不能掛母卡；只選備忘時，狀態就只有結案和封存
  const hasNote = cards.some(c => c.type === NOTE_TYPE);
  const statuses = cards.every(c => c.type === NOTE_TYPE) ? ['已完成', '已封存'] : COLUMNS;
  const sameProject = () => {
    if (new Set(cards.map(c => c.project)).size === 1) return true;
    toast(L('請選同一專案的卡片', 'Choose cards from the same project'));
    return false;
  };
  async function removeParent() {
    try {
      const list = cards.map(c => ({ id: c.cardId, version: c.version }));
      writes.showParentResult(await writes.setParent(list, null));
    } catch (err) {
      toast((err as Error).message);
    }
  }
  return (
    <>
      {n > 0 && (
        <div className="batch-bar card-status-batch" role="group" aria-label={L('批次操作', 'Batch actions')}>
          <strong>{L(`已選 ${n} 張`, `${n} selected`)}</strong>
          {!hasNote && (
            <>
              <button
                type="button"
                className="btn small"
                data-family-batch="pick"
                onClick={() => sameProject() && setPicking(true)}
              >
                {L('加到母卡…', 'Add to parent…')}
              </button>
              <button
                type="button"
                className="btn small"
                data-family-batch="remove"
                onClick={() => sameProject() && void removeParent()}
              >
                {L('移出母卡', 'Remove from parent')}
              </button>
            </>
          )}
          {human && (
            <details className="st-menu">
              <summary className="btn small">{L('改狀態', 'Change status')} ▾</summary>
              <div className="st-list">
                {statuses.map(s => (
                  <button
                    key={s}
                    type="button"
                    className="st-it"
                    data-board-status={s}
                    onClick={e => {
                      e.currentTarget.closest('details')?.removeAttribute('open');
                      setStatus(s);
                    }}
                  >
                    {statusName(s)}
                  </button>
                ))}
              </div>
            </details>
          )}
          <button
            type="button"
            className="btn small"
            data-board-status-clear
            onClick={() => setWorkState({ batchSel: [] })}
          >
            {t('取消選取')}
          </button>
        </div>
      )}
      {status && (
        <StatusDialog
          title={L('批次改狀態', 'Change card statuses')}
          message={L(
            `將 ${n} 張卡改為「${statusName(status)}」`,
            `Change ${n} selected cards to “${statusName(status)}”`,
          )}
          required={status === '已完成'}
          submit={reason => writes.batchStatus(cards, status, reason)}
          onClose={() => setStatus('')}
        />
      )}
      {picking && cards[0] && (
        <ParentPicker project={cards[0].project} cards={cards} onClose={() => setPicking(false)} />
      )}
    </>
  );
}
