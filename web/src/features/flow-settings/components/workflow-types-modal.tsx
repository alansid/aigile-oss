// 卡片類型預設流程設定彈窗（flowTypesModal）：決定哪些卡片類型新開時預設套用此流程
import { useState } from 'react';
import { L, t } from '../../../shared/i18n';
import { Modal } from '../../../shared/ui/modal';
import type { WorkflowFlowConfig } from '../types';

const CARD_TYPES = ['工作', '阻塞'] as const;

export function WorkflowTypesModal({
  flow,
  typeDefaults,
  onApply,
  onClose,
}: {
  flow: WorkflowFlowConfig;
  typeDefaults: Record<string, string | null>;
  onApply: (nextDefaults: Record<string, string | null>) => void;
  onClose: () => void;
}) {
  const [checked, setChecked] = useState<string[]>(() =>
    CARD_TYPES.filter(ct => typeDefaults[ct] === flow.id),
  );

  function toggle(ct: string) {
    setChecked(prev => (prev.includes(ct) ? prev.filter(x => x !== ct) : [...prev, ct]));
  }

  function handleSave() {
    const next: Record<string, string | null> = { ...typeDefaults };
    for (const ct of CARD_TYPES) {
      if (checked.includes(ct)) next[ct] = flow.id;
      else if (next[ct] === flow.id) delete next[ct];
    }
    onApply(next);
    onClose();
  }

  return (
    <Modal
      title={`${L('套用卡片類型', 'Default card types')} · ${flow.name}`}
      size="narrow"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('取消')}
          </button>
          <button type="button" className="btn primary" onClick={handleSave}>
            {t('套用')}
          </button>
        </>
      }
    >
      <div className="stack" data-testid="workflow-types-modal">
        <p className="muted small">
          {L(
            '勾選的卡片類型在新建卡片時，會預設套用這條流程。',
            'Checked card types will use this workflow by default when creating new cards.',
          )}
        </p>
        {CARD_TYPES.map(ct => (
          <label key={ct} className="chk">
            <input type="checkbox" checked={checked.includes(ct)} onChange={() => toggle(ct)} /> {t(ct)}
          </label>
        ))}
      </div>
    </Modal>
  );
}
