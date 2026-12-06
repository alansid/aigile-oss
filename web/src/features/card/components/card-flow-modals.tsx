import { useQuery } from '@tanstack/react-query';
import { api } from '../../../shared/api/api';
// 卡片流程步驟輔助彈窗：步驟提問（flowV2Ask）、回報必交項目（flowV2Report）、修改需求（flowReviseModal）、改派（flowAssign）
import { useState, type FormEvent } from 'react';
import type { Participant } from '../../../shared/api/types';
import { L, t } from '../../../shared/i18n';
import { Modal } from '../../../shared/ui/modal';
import { Select } from '../../../shared/ui/select';
import { toast } from '../../../shared/ui/toast';
import { useCardAction } from '../queries';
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
