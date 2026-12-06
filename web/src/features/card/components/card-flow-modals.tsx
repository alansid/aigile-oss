// 卡片流程步驟輔助彈窗：步驟提問（flowV2Ask）、回報必交項目（flowV2Report）、修改需求（flowReviseModal）、改派（flowAssign）
import { useState, type FormEvent } from 'react';
import type { Participant } from '../../../shared/api/types';
import { L, t } from '../../../shared/i18n';
import { Modal } from '../../../shared/ui/modal';
import { Select } from '../../../shared/ui/select';
import { toast } from '../../../shared/ui/toast';
import { useCardAction } from '../queries';
import type { CardDetail } from '../types';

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
  const action = useCardAction();
  const [question, setQuestion] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!question.trim()) return;
    await action.mutateAsync({
      cardId: card.cardId,
      path: `steps/${encodeURIComponent(stepId)}/ask`,
      body: { question: question.trim() },
    });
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
          <button type="submit" form="flow-ask-form" className="btn primary" disabled={action.isPending}>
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
  itemLabel,
  onClose,
}: {
  card: CardDetail;
  stepId: string;
  conditionId: string;
  itemKey: string;
  itemLabel: string;
  onClose: () => void;
}) {
  const action = useCardAction();
  const [value, setValue] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!value.trim()) return;
    await action.mutateAsync({
      cardId: card.cardId,
      path: `steps/${encodeURIComponent(stepId)}/report`,
      body: { conditionId, key: itemKey, value: value.trim() },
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
          <button type="submit" form="flow-report-form" className="btn primary" disabled={action.isPending}>
            {t('送出')}
          </button>
        </>
      }
    >
      <form id="flow-report-form" className="stack" onSubmit={e => void handleSubmit(e)}>
        <label>
          {itemLabel}
          <textarea
            rows={3}
            required
            maxLength={1000}
            value={value}
            onChange={e => setValue(e.target.value)}
          />
        </label>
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

export function FlowAssignModal({
  card,
  stepId,
  stepName,
  participants,
  onClose,
}: {
  card: CardDetail;
  stepId: string;
  stepName: string;
  participants: Participant[];
  onClose: () => void;
}) {
  const action = useCardAction();
  const [assigneeId, setAssigneeId] = useState(participants[0]?.participantId ?? '');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!assigneeId) return;
    await action.mutateAsync({
      cardId: card.cardId,
      path: `steps/${encodeURIComponent(stepId)}/assign`,
      body: { participantId: assigneeId },
    });
    toast(L('已改派步驟負責人', 'Step assignee updated'));
    onClose();
  }

  return (
    <Modal
      title={`${L('改派負責人', 'Reassign step')} · ${stepName}`}
      size="narrow"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('取消')}
          </button>
          <button type="submit" form="flow-assign-form" className="btn primary" disabled={action.isPending}>
            {t('確定')}
          </button>
        </>
      }
    >
      <form id="flow-assign-form" className="stack" onSubmit={e => void handleSubmit(e)}>
        <label>
          {t('負責人')}
          <Select
            label={t('負責人')}
            member
            value={assigneeId}
            options={participants.map(p => ({ value: p.participantId, label: p.name }))}
            onChange={setAssigneeId}
          />
        </label>
      </form>
    </Modal>
  );
}
