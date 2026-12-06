// 做完等人驗收的卡：勾選、一起驗收通過。看板「等確認」欄與工作總覽用同一份勾選
import { canVerifyDone, doneWaiting, type Card } from '../../../../shared/cards';
import { t } from '../../../../shared/i18n';
import { verifyingMe } from '../../../../shared/todo';
import { confirmDialog } from '../../../../shared/ui/confirm';
import { useWork } from '../../work/context';
import { setWorkState } from '../../work/store';
import { useBoardWrites } from '../../work/writes';

export function useVerifyRules() {
  const { me } = useWork();
  const human = me.memberType === 'human';
  return {
    can: (c: Card) => canVerifyDone(c, me.participantId, me.memberType),
    /** 自己做完的要別人驗 */
    selfDone: (c: Card) => doneWaiting(c) && human && c.done?.by?.participantId === me.participantId,
    waitingMe: (c: Card) => verifyingMe(c, me.participantId, human),
  };
}

export function DoneBar({ listed }: { listed: Card[] }) {
  const { state } = useWork();
  const rules = useVerifyRules();
  const writes = useBoardWrites();
  const can = listed.filter(rules.can);
  if (!can.length) return null;
  const picked = can.filter(c => state.doneSel.includes(c.cardId)).map(c => c.cardId);
  const n = picked.length;
  const other = listed.filter(rules.waitingMe).length;
  async function verifyPicked() {
    const ok = await confirmDialog({
      title: t(`把 ${n} 張標為驗收通過？`),
      confirmText: t(`驗收通過 ${n}`),
      message: t(
        `這 ${n} 張已完成的卡會記你驗收，跟一張一張按「驗收通過」一樣。要退回的請取消勾選，打開卡片按「重新打開」。`,
      ),
    });
    if (ok) await writes.verify(picked);
  }
  return (
    <div className="batch-bar done-batch" role="group" aria-label={t('批次驗收通過')}>
      <label className="sugg-check ask-all">
        <input
          type="checkbox"
          data-done-all
          checked={n === can.length}
          onChange={e => setWorkState({ doneSel: e.target.checked ? can.map(c => c.cardId) : [] })}
          aria-label={t('全選做完等驗收的')}
        />{' '}
        <span className="small">{t('全選')}</span>
      </label>
      <span className="small">{t(`已選 ${n} 張`)}</span>
      {other > 0 && <span className="muted small">{t(`另 ${other} 張要先回覆`)}</span>}
      <button
        type="button"
        className="btn small primary batch-go"
        data-done-batch
        disabled={!n}
        onClick={() => void verifyPicked()}
      >
        {t(`驗收通過（${n}）`)}
      </button>
    </div>
  );
}

export function DoneCheck({ card, label }: { card: Card; label: string }) {
  const { state } = useWork();
  return (
    <label className="sugg-check">
      <input
        type="checkbox"
        data-done-check={card.cardId}
        checked={state.doneSel.includes(card.cardId)}
        aria-label={label}
        onChange={e => {
          const rest = state.doneSel.filter(id => id !== card.cardId);
          setWorkState({ doneSel: e.target.checked ? [...rest, card.cardId] : rest });
        }}
      />
    </label>
  );
}
