// 卡片步驟條件上的人類操作：同意／退回（要人點頭）、平台保護不同意（退回前一步、先擋著、停掉）、
// 解除擋著、撤回、轉給別人、放行／再給一次／停掉。跟舊畫面、「要你處理」走同一組 API（steps/:id/decide、protect、escalation、transfer）。
import { useState, type FormEvent } from 'react';
import { L, t } from '../../../shared/i18n';
import { Modal } from '../../../shared/ui/modal';
import { toast } from '../../../shared/ui/toast';
import { useCardAction } from '../queries';
import type { CardDetail, FlowCondition, FlowStep } from '../types';

const STATE: Record<string, [string, string]> = {
  passed: ['過了', 'Passed'],
  waiting: ['等人處理', 'Waiting'],
  missing: ['還缺東西', 'Missing'],
  released: ['放行', 'Released'],
  escalated: ['超過退回次數', 'Over the limit'],
  rejected: ['被退回', 'Sent back'],
  noJudge: ['沒人能判', 'No one can judge'],
};
export function condStateText(state: string): string {
  const pair = STATE[state];
  return pair ? L(pair[0], pair[1]) : state;
}
const TYPE: Record<string, [string, string]> = {
  judge: ['檢查項目', 'Check item'],
  require: ['開始前要有', 'Before start'],
  check: ['交出檢查', 'Delivery check'],
  review: ['要審查', 'Review'],
  approve: ['要人點頭', 'Sign-off'],
  approval: ['要人點頭', 'Sign-off'],
  protect: ['🔒 平台保護', '🔒 Platform protection'],
  gate: ['🔒 要先符合', '🔒 Must pass first'],
};
export function condTypeText(type: string): string {
  const pair = TYPE[type];
  return pair ? L(pair[0], pair[1]) : type;
}

type Ask = {
  title: string;
  ok: string;
  path: string;
  body: Record<string, unknown>;
  done: string;
  needReason: boolean;
} | null;

export function FlowCondActions({
  card,
  step,
  cond,
  meId,
}: {
  card: CardDetail;
  step: FlowStep;
  cond: FlowCondition;
  meId: string;
}) {
  const action = useCardAction();
  const [ask, setAsk] = useState<Ask>(null);
  const [reason, setReason] = useState('');
  const base = `steps/${encodeURIComponent(step.stepId)}`;
  const waiting = cond.state === 'waiting' || cond.state === 'escalated';

  const run = async (path: string, body: Record<string, unknown>, done: string) => {
    await action.mutateAsync({ cardId: card.cardId, path: `${base}/${path}`, body });
    toast(done);
  };
  const open = (next: NonNullable<Ask>) => {
    setReason('');
    setAsk(next);
  };
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ask || (ask.needReason && !reason.trim())) return;
    await run(ask.path, { ...ask.body, ...(reason.trim() ? { reason: reason.trim() } : {}) }, ask.done);
    setAsk(null);
  }
  const proxy = cond.choices?.[0];
  const onBehalf = proxy && proxy.ownerId !== meId;

  const buttons: React.ReactNode[] = [];
  if ((cond.type === 'approve' || cond.type === 'approval') && cond.canDecide) {
    buttons.push(
      <button
        key="agree"
        type="button"
        className="btn small primary"
        data-act="flow-v2-agree"
        disabled={action.isPending}
        onClick={() => void run('decide', { conditionId: cond.id, result: 'approve' }, t('記下了'))}
      >
        {onBehalf ? L('代他人同意', 'Approve on behalf') : L('同意', 'Agree')}
      </button>,
      <button
        key="reject"
        type="button"
        className="btn small"
        data-act="flow-v2-reject"
        disabled={action.isPending}
        onClick={() =>
          open({
            title: `${L('不同意，退回', 'Send back')}：${step.name}`,
            ok: L('退回', 'Send back'),
            path: 'decide',
            body: { conditionId: cond.id, result: 'reject' },
            done: t('已退回'),
            needReason: true,
          })
        }
      >
        {L('不同意，退回…', 'Send back…')}
      </button>,
    );
  }
  if (cond.type === 'protect' && cond.canDecide) {
    const why = (choice: string, title: string): NonNullable<Ask> => ({
      title: `${title}：${step.name}`,
      ok: t('確定'),
      path: 'protect',
      body: { choice },
      done: t('記下了'),
      needReason: true,
    });
    buttons.push(
      <span key="refuse" className="muted">
        {L('不同意：', 'To refuse:')}
      </span>,
      <button
        key="pback"
        type="button"
        className="btn small"
        data-act="flow-v2-pback"
        onClick={() => open(why('back', L('退回前一步', 'Back one step')))}
      >
        {L('退回前一步…', 'Back one step…')}
      </button>,
      <button
        key="hold"
        type="button"
        className="btn small"
        data-act="flow-v2-hold"
        onClick={() => open(why('hold', L('先擋著', 'Hold')))}
      >
        {L('先擋著…', 'Hold…')}
      </button>,
      <button
        key="pstop"
        type="button"
        className="btn small danger-outline"
        data-act="flow-v2-pstop"
        onClick={() => open(why('stop', L('停掉這張卡', 'Stop this card')))}
      >
        {L('停掉…', 'Stop…')}
      </button>,
    );
  }
  if (cond.type === 'protect' && cond.canUnhold) {
    buttons.push(
      <button
        key="unhold"
        type="button"
        className="btn small primary"
        data-act="flow-v2-unhold"
        onClick={() =>
          open({
            title: `${L('解除', 'Release the hold')}：${step.name}`,
            ok: t('確定'),
            path: 'protect',
            body: { choice: 'unhold' },
            done: t('記下了'),
            needReason: true,
          })
        }
      >
        {L('解除，回到等同意…', 'Release the hold…')}
      </button>,
    );
  }
  if (cond.type === 'protect' && cond.canWithdraw) {
    buttons.push(
      <button
        key="withdraw"
        type="button"
        className="btn small"
        data-act="flow-v2-withdraw"
        disabled={action.isPending}
        onClick={() => void run('protect', { choice: 'withdraw' }, t('記下了'))}
      >
        {L('撤回我的同意', 'Withdraw my approval')}
      </button>,
    );
  }
  if (cond.canEscalate && waiting) {
    buttons.push(
      <button
        key="retry"
        type="button"
        className="btn small"
        data-act="flow-v2-retry"
        disabled={action.isPending}
        onClick={() => void run('escalation', { conditionId: cond.id, choice: 'retry' }, t('記下了'))}
      >
        {L('再給一次', 'One more try')}
      </button>,
      <button
        key="release"
        type="button"
        className="btn small"
        data-act="flow-v2-release"
        onClick={() =>
          open({
            title: `${L('放行', 'Release')}：${step.name}`,
            ok: t('確定'),
            path: 'escalation',
            body: { conditionId: cond.id, choice: 'release' },
            done: t('記下了'),
            needReason: true,
          })
        }
      >
        {L('放行…', 'Release…')}
      </button>,
      <button
        key="stop"
        type="button"
        className="btn small danger-outline"
        data-act="flow-v2-stop"
        onClick={() =>
          open({
            title: `${L('停掉', 'Stop')}：${step.name}`,
            ok: t('確定'),
            path: 'escalation',
            body: { conditionId: cond.id, choice: 'stop' },
            done: t('記下了'),
            needReason: true,
          })
        }
      >
        {L('停掉…', 'Stop…')}
      </button>,
    );
  }
  if (!buttons.length) return null;
  const isApprovePair = (cond.type === 'approve' || cond.type === 'approval') && !!cond.canDecide;
  return (
    <>
      <div
        className={isApprovePair ? 'flow-stepbox-acts flow-cond-approve-acts' : 'flow-stepbox-acts'}
        data-flow-cond-acts={cond.id}
      >
        {buttons}
      </div>
      {ask && (
        <Modal
          title={ask.title}
          size="narrow"
          onClose={() => setAsk(null)}
          foot={
            <>
              <button type="button" className="btn" onClick={() => setAsk(null)}>
                {t('取消')}
              </button>
              <button
                type="submit"
                form="flow-cond-form"
                className="btn primary"
                disabled={action.isPending || (ask.needReason && !reason.trim())}
              >
                {ask.ok}
              </button>
            </>
          }
        >
          <form id="flow-cond-form" className="stack" onSubmit={e => void submit(e)}>
            <label>
              {L('原因（會留在卡片紀錄）', 'Reason (kept in the card log)')}
              <textarea
                rows={3}
                required
                maxLength={500}
                value={reason}
                onChange={e => setReason(e.target.value)}
              />
            </label>
          </form>
        </Modal>
      )}
    </>
  );
}
