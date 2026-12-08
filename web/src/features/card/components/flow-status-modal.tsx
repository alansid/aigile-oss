import { useState, type FormEvent } from 'react';
import { L, t } from '../../../shared/i18n';
import { Modal } from '../../../shared/ui/modal';
import { Select } from '../../../shared/ui/select';
import { toast } from '../../../shared/ui/toast';
import { useCardAction, useCardDetail } from '../queries';

const protectedActions = new Set(['commit', 'pushMain', 'migrate', 'deploy']);

export function FlowStatusModal({
  cardId,
  close,
  onClose,
}: {
  cardId: string;
  close: boolean;
  onClose: () => void;
}) {
  const { data: card, isLoading, error } = useCardDetail(cardId);
  const action = useCardAction();
  const [chosen, setChosen] = useState<string | null>(null);
  const [result, setResult] = useState('done');
  const [reason, setReason] = useState('');
  const [notify, setNotify] = useState(false);
  const [failure, setFailure] = useState('');
  const flow = card?.workflow?.flowV2;
  const all = flow?.jumpSteps ?? [];
  const legal = all.filter(
    s => s.kind !== 'decision' && !s.decision && !s.auto && !protectedActions.has(s.action ?? ''),
  );
  const current = flow?.state?.stepId ?? card?.workflow?.next?.[0]?.stepId;
  const index = all.findIndex(s => s.id === current);
  const preferred = all.slice(index + 1).find(s => legal.includes(s)) ?? legal[0];
  const stepId = chosen ?? preferred?.id ?? '';

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!flow?.canIntervene || !reason.trim() || (!close && !stepId)) return;
    setFailure('');
    try {
      await action.mutateAsync({
        cardId,
        path: 'flow-jump',
        body: close
          ? { stepId: '__close__', result, reason: reason.trim() }
          : { stepId, reason: reason.trim(), notifyMembers: notify },
      });
      toast(close ? t('已結案') : t('已跳轉流程步驟'));
      onClose();
    } catch (err) {
      setFailure((err as Error).message);
    }
  }

  return (
    <Modal
      title={close ? L('直接結案', 'Close now') : L('跳到某一步', 'Jump to a step')}
      size="narrow"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('取消')}
          </button>
          <button
            form="flow-status-form"
            className="btn primary"
            disabled={action.isPending || !flow?.canIntervene || (!close && !stepId)}
          >
            {t('確定')}
          </button>
        </>
      }
    >
      <form id="flow-status-form" className="stack" onSubmit={e => void submit(e)}>
        {isLoading && <p>{t('載入中…')}</p>}
        {(error || failure) && (
          <p role="alert" className="error">
            {failure || (error as Error).message}
          </p>
        )}
        {card && !flow?.canIntervene && (
          <p role="alert">
            {L(
              '只有專案負責人或管理員可以操作流程。',
              'Only project managers or administrators can change the workflow.',
            )}
          </p>
        )}
        {flow?.canIntervene && (
          <>
            {close ? (
              <label>
                {t('結案結果')}
                <Select
                  label={t('結案結果')}
                  value={result}
                  options={[
                    { value: 'done', label: L('已完成', 'Done') },
                    { value: 'dropped', label: L('不做了', 'Dropped') },
                  ]}
                  onChange={setResult}
                />
              </label>
            ) : (
              <label>
                {t('跳到步驟')}
                <Select
                  label={t('跳到步驟')}
                  value={stepId}
                  options={legal.map(s => ({
                    value: s.id,
                    label: s.otherBranch ? s.name + L('（另一條分支）', ' (another branch)') : s.name,
                    keep: true,
                  }))}
                  onChange={setChosen}
                />
              </label>
            )}
            {!close && !legal.length && <p>{L('沒有可跳轉的步驟。', 'No eligible steps are available.')}</p>}
            <label>
              {t('原因')}
              <textarea
                rows={2}
                required
                maxLength={500}
                value={reason}
                onChange={e => setReason(e.target.value)}
              />
            </label>
            {!close && (
              <label className="small flow-chk">
                <input type="checkbox" checked={notify} onChange={e => setNotify(e.target.checked)} />
                <span>{L('通知成員', 'Notify members')}</span>
              </label>
            )}
          </>
        )}
      </form>
    </Modal>
  );
}
