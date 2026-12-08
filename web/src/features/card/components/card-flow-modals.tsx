import { useQuery } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
// 卡片流程步驟輔助彈窗：步驟提問（flowV2Ask）、回報必交項目（flowV2Report）、修改需求（flowReviseModal）、改派（flowAssign）
import { useRef, useState, type FormEvent } from 'react';
import { L, t } from '../../../shared/i18n';
import { Modal } from '../../../shared/ui/modal';
import { Select } from '../../../shared/ui/select';
import { toast } from '../../../shared/ui/toast';
import { useCardAction, usePostMessage } from '../queries';
import type { CardDetail, FlowReportDocument } from '../types';

export function FlowStepAskModal({
  card,
  stepId,
  stepName,
  onClose,
}: {
  card: CardDetail;
  stepId: string;
  stepName: string;
  onClose: () => void;
}) {
  const post = usePostMessage();
  const [question, setQuestion] = useState('');
  const requestId = useRef(crypto.randomUUID()); // 同一個視窗重按送出不會發兩則

  // 步驟提問＝發一則掛在這張卡上的 [需確認] 訊息給這一步的負責人（沒有負責人就給卡片負責人）；
  // 以前打了不存在的 steps/:id/ask，失敗又沒訊息，按送出看起來毫無反應（PLAT-733）。
  const step = card.workflow?.steps.find(x => x.stepId === stepId);
  const idOf = (v: unknown) =>
    v && typeof v === 'object' ? (v as { participantId?: string }).participantId : undefined;
  const target = idOf(step?.doer) ?? idOf(step?.assignee) ?? card.owner?.participantId;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const q = question.trim();
    if (!q || post.isPending) return;
    try {
      await post.mutateAsync({
        requestId: requestId.current,
        text: `[需確認] ${card.cardId} ${stepName}｜${q}`,
        cardId: card.cardId,
        project: card.project,
        ...(target ? { recipientIds: [target], replyFrom: [target] } : {}),
      });
    } catch (err) {
      toast(err instanceof Error ? err.message : L('提問送出失敗', 'Could not send the question'));
      return;
    }
    toast(L('已送出步驟提問', 'Step question sent'));
    onClose();
  }

  return (
    <Modal
      title={`${L('步驟提問', 'Step question')} · ${stepName}`}
      size="narrow"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('取消')}
          </button>
          <button type="submit" form="flow-ask-form" className="btn primary" disabled={post.isPending}>
            {t('送出')}
          </button>
        </>
      }
    >
      <form id="flow-ask-form" className="stack" onSubmit={e => void handleSubmit(e)}>
        <label>
          {L('想問什麼', 'Question')}
          <textarea
            rows={3}
            required
            maxLength={500}
            value={question}
            onChange={e => setQuestion(e.target.value)}
          />
        </label>
      </form>
    </Modal>
  );
}

export function FlowStepReportModal({
  card,
  stepId,
  conditionId,
  itemKey,
  itemType,
  itemLabel,
  onClose,
}: {
  card: CardDetail;
  stepId: string;
  conditionId: string;
  itemKey: string;
  itemType?: string;
  itemLabel: string;
  onClose: () => void;
}) {
  const action = useCardAction();
  const [value, setValue] = useState('');
  const [docIds, setDocIds] = useState<string[]>([]);
  const canAttach = itemType !== 'sha' && itemKey !== 'sha' && !!card.project;
  const docs = useQuery({
    queryKey: ['files', 'flow-report', card.project],
    queryFn: () =>
      api<{ items: Array<FlowReportDocument & { updatedAt: string }> }>(
        `/api/projects/${encodeURIComponent(card.project)}/docs`,
      ),
    enabled: canAttach,
  });
  const choices = [...(docs.data?.items ?? [])]
    .filter(doc => itemType !== 'image' || /^(png|jpe?g)$/i.test(doc.ext))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 12);
  const canSubmit = itemType === 'image' ? docIds.length > 0 : !!(value.trim() || docIds.length);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    await action.mutateAsync({
      cardId: card.cardId,
      path: `steps/${encodeURIComponent(stepId)}/report`,
      body: {
        conditionId,
        items: [{ key: itemKey, value: value.trim(), ...(docIds.length ? { docIds } : {}) }],
      },
    });
    toast(L('已回報項目', 'Item reported'));
    onClose();
  }

  return (
    <Modal
      title={`${L('回報', 'Report')} · ${itemLabel}`}
      size="narrow"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('取消')}
          </button>
          <button
            type="submit"
            form="flow-report-form"
            className="btn primary"
            disabled={action.isPending || !canSubmit}
          >
            {t('送出')}
          </button>
        </>
      }
    >
      <form id="flow-report-form" className="stack" onSubmit={e => void handleSubmit(e)}>
        <label>
          {itemLabel}
          <textarea rows={3} maxLength={500} value={value} onChange={e => setValue(e.target.value)} />
        </label>
        {canAttach && (
          <fieldset className="flow-pick-docs">
            <legend>{L('附文件區的檔（最多 4 個）', 'Attach project files (up to 4)')}</legend>
            {docs.isLoading ? (
              <span>{t('載入中…')}</span>
            ) : docs.error ? (
              <span role="alert">{docs.error.message}</span>
            ) : choices.length ? (
              choices.map(doc => (
                <label key={doc.docId}>
                  <input
                    type="checkbox"
                    checked={docIds.includes(doc.docId)}
                    disabled={docIds.length >= 4 && !docIds.includes(doc.docId)}
                    onChange={e => {
                      const checked = e.target.checked;
                      setDocIds(ids => (checked ? [...ids, doc.docId] : ids.filter(id => id !== doc.docId)));
                    }}
                  />
                  {doc.name}
                </label>
              ))
            ) : (
              <span>{L('文件區還沒有符合的檔案', 'No matching project files')}</span>
            )}
          </fieldset>
        )}
      </form>
    </Modal>
  );
}

export function FlowReviseModal({ card, onClose }: { card: CardDetail; onClose: () => void }) {
  const action = useCardAction();
  const [text, setText] = useState('');
  const [reason, setReason] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    await action.mutateAsync({
      cardId: card.cardId,
      path: 'flow-revise',
      body: { text: text.trim(), reason: reason.trim() },
    });
    toast(L('已更新需求版本', 'Requirement revised'));
    onClose();
  }

  return (
    <Modal
      title={L('修改需求', 'Revise requirement')}
      size="form"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('取消')}
          </button>
          <button type="submit" form="flow-revise-form" className="btn primary" disabled={action.isPending}>
            {t('儲存')}
          </button>
        </>
      }
    >
      <form id="flow-revise-form" className="stack" onSubmit={e => void handleSubmit(e)}>
        <label>
          {L('新版需求內容', 'Updated requirement')}
          <textarea rows={4} required maxLength={2000} value={text} onChange={e => setText(e.target.value)} />
        </label>
        <label>
          {L('修改原因', 'Reason for revision')}
          <input maxLength={300} value={reason} onChange={e => setReason(e.target.value)} />
        </label>
      </form>
    </Modal>
  );
}

interface StepCandidate {
  participantId: string;
  name: string;
  memberType: 'human' | 'ai';
  online: boolean;
  busy: number;
  didSameRole?: boolean;
}

interface StepPeopleResponse {
  stepId: string;
  doer?: { participantId: string; name: string; offline?: boolean };
  canAssign: boolean;
  candidates: StepCandidate[];
}

export function FlowAssignModal({
  card,
  stepId,
  stepName,
  onClose,
}: {
  card: CardDetail;
  stepId: string;
  stepName: string;
  onClose: () => void;
}) {
  const action = useCardAction();
  const [assigneeId, setAssigneeId] = useState('');
  const [reason, setReason] = useState('');
  const [submitError, setSubmitError] = useState('');

  const people = useQuery({
    queryKey: ['flow-step-people', card.cardId, stepId],
    queryFn: () =>
      api<StepPeopleResponse>(
        `/api/cards/${encodeURIComponent(card.cardId)}/steps/${encodeURIComponent(stepId)}/people`,
      ),
  });

  const step = card.workflow?.steps.find(x => x.stepId === stepId);
  const stepDoer = step?.doer && typeof step.doer === 'object' ? step.doer : undefined;
  const currentDoer = people.data?.doer ?? (stepDoer?.participantId ? stepDoer : undefined);
  const currentDoerId = currentDoer?.participantId;
  const candidates = people.data?.candidates ?? [];
  const selectable = candidates.filter(c => c.participantId !== currentDoerId);
  const effectiveAssigneeId =
    assigneeId && selectable.some(c => c.participantId === assigneeId)
      ? assigneeId
      : (selectable[0]?.participantId ?? '');
  const canAssign = people.data ? people.data.canAssign : true;
  const blockedMessage = people.error
    ? people.error instanceof Error
      ? people.error.message
      : L('無法載入可改派名單', 'Could not load eligible assignees')
    : people.data && !canAssign
      ? L(
          '只有現在做的人、專案負責人或管理員能改派這一步。',
          'Only the current assignee, a project lead, or an admin can reassign this step.',
        )
      : people.data && selectable.length === 0
        ? L('這一步沒有其他可改派的人選。', 'No other eligible candidates for this step.')
        : '';
  const options = candidates.map(c => {
    const isCurrent = c.participantId === currentDoerId;
    const meta = [
      c.online ? L('在線', 'Online') : L('不在線', 'Offline'),
      L(`手上 ${c.busy} 張`, `${c.busy} active`),
    ];
    if (c.didSameRole) meta.push(L('做過這張卡', 'worked on card'));
    if (isCurrent) meta.push(L('目前負責', 'current'));
    return {
      value: c.participantId,
      label: c.name,
      desc: meta.join(' · '),
      disabled: isCurrent,
      keep: true,
    };
  });

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const to = effectiveAssigneeId;
    const trimmedReason = reason.trim();
    if (!to) {
      setSubmitError(L('請先選擇要改派的對象', 'Please choose an assignee'));
      return;
    }
    if (!trimmedReason) {
      setSubmitError(L('請填寫改派原因', 'Please enter a reason for reassignment'));
      return;
    }
    setSubmitError('');
    try {
      await action.mutateAsync({
        cardId: card.cardId,
        path: `steps/${encodeURIComponent(stepId)}/assign`,
        body: { to, reason: trimmedReason },
      });
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : L('改派失敗，請稍後再試', 'Could not reassign this step'),
      );
      return;
    }
    toast(L('已改派步驟負責人', 'Step assignee updated'));
    onClose();
  }

  return (
    <Modal
      title={`${currentDoer ? L('改派負責人', 'Reassign step') : L('指定負責人', 'Assign step')} · ${stepName}`}
      size="narrow"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('取消')}
          </button>
          <button
            type="submit"
            form="flow-assign-form"
            className="btn primary"
            disabled={action.isPending || people.isLoading || !canAssign || !effectiveAssigneeId}
          >
            {t('確定')}
          </button>
        </>
      }
    >
      <form id="flow-assign-form" className="stack" onSubmit={e => void handleSubmit(e)}>
        {currentDoer?.name && (
          <p className="muted">
            {L('目前負責：', 'Current assignee: ')}
            <b>{currentDoer.name}</b>
            {'offline' in currentDoer && currentDoer.offline ? L('（不在線）', ' (offline)') : ''}
          </p>
        )}
        {people.isLoading ? (
          <p className="muted">{t('載入中…')}</p>
        ) : (
          <>
            {options.length > 0 && (
              <label>
                {t('負責人')}
                <Select
                  label={t('負責人')}
                  member
                  disabled={!canAssign || selectable.length === 0}
                  value={effectiveAssigneeId}
                  options={options}
                  onChange={v => {
                    setAssigneeId(v);
                    setSubmitError('');
                  }}
                />
              </label>
            )}
            <label>
              {L('改派原因', 'Reason')}
              <input
                required
                maxLength={300}
                disabled={!canAssign || selectable.length === 0}
                placeholder={L('說明為什麼改派給這一位', 'Why reassign to this person')}
                value={reason}
                onChange={e => {
                  setReason(e.target.value);
                  setSubmitError('');
                }}
              />
            </label>
          </>
        )}
        {(blockedMessage || submitError) && (
          <p role="alert" className="error">
            {submitError || blockedMessage}
          </p>
        )}
      </form>
    </Modal>
  );
}
