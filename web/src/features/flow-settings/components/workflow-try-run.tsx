// 流程編輯器「試跑」分頁：模擬大改／小改、是否動資料庫與決策點答案，列出實際會走過的步驟路徑
import { useState } from 'react';
import { L } from '../../../shared/i18n';
import { Select } from '../../../shared/ui/select';
import type { WorkflowStepConfig } from '../types';

function simulateSteps(
  steps: WorkflowStepConfig[],
  touchesDb: boolean,
  hasUi: boolean,
  choices: Record<string, string>,
) {
  let stopped = false;
  return steps.map(step => {
    if (stopped) {
      return {
        step,
        outcome: 'skipped' as const,
        reason: L('前方決策點已結束流程', 'Ended at earlier decision'),
      };
    }
    if (step.skipWhen === 'noDbChanges' && !touchesDb) {
      return { step, outcome: 'skipped' as const, reason: L('沒有資料庫變更', 'No database changes') };
    }
    if (step.skipWhen === 'noUiChanges' && !hasUi) {
      return { step, outcome: 'skipped' as const, reason: L('沒有介面變更', 'No UI changes') };
    }
    if (step.kind === 'decision' && step.decision?.options?.length) {
      const pickedId = choices[step.id] || step.decision.options[0]!.id;
      const opt = step.decision.options.find(o => o.id === pickedId) ?? step.decision.options[0]!;
      if (opt.end) stopped = true;
      return {
        step,
        outcome: 'decision' as const,
        reason: opt.end
          ? L(`選「${opt.label}」→ 結束流程`, `Chose "${opt.label}" -> end flow`)
          : L(`選「${opt.label}」→ 繼續`, `Chose "${opt.label}" -> continue`),
      };
    }
    return {
      step,
      outcome: 'run' as const,
      reason: `${step.assignee.id || L('負責人', 'Owner')}${step.review ? ` · ${L('要審查', 'Review')}` : ''}`,
    };
  });
}

export function WorkflowTryRun({ steps }: { steps: WorkflowStepConfig[] }) {
  const [size, setSize] = useState<'major' | 'minor'>('major');
  const [touchesDb, setTouchesDb] = useState(false);
  const [hasUi, setHasUi] = useState(true);
  const [choices, setChoices] = useState<Record<string, string>>({});

  if (!steps.length) {
    return <p className="muted small">{L('尚無步驟可試跑。', 'No steps to simulate.')}</p>;
  }

  const rows = simulateSteps(steps, touchesDb, hasUi, choices);

  return (
    <div className="wf-try-run stack" data-testid="workflow-try-run">
      <div className="row" style={{ flexWrap: 'wrap', gap: 12 }}>
        <label>
          {L('卡片大小', 'Card size')}
          <Select
            label={L('卡片大小', 'Card size')}
            value={size}
            options={[
              { value: 'major', label: L('大改', 'Big change'), keep: true },
              { value: 'minor', label: L('小改', 'Small change'), keep: true },
            ]}
            onChange={v => setSize(v as 'major' | 'minor')}
          />
        </label>
        <label className="chk small">
          <input type="checkbox" checked={touchesDb} onChange={e => setTouchesDb(e.target.checked)} />{' '}
          {L('有動資料庫', 'Changes database')}
        </label>
        <label className="chk small">
          <input type="checkbox" checked={hasUi} onChange={e => setHasUi(e.target.checked)} />{' '}
          {L('有介面變更', 'Has UI changes')}
        </label>
      </div>

      <ol className="settings-workflow-steps">
        {rows.map(({ step, outcome, reason }, idx) => (
          <li key={step.id} className={`wf-try-row wf-try-${outcome}`}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span>
                <b>
                  {idx + 1}. {step.name}
                </b>{' '}
                <span className={`pill-tag ${outcome === 'skipped' ? 'grey' : 'blue'}`}>
                  {outcome === 'skipped'
                    ? L('跳過', 'Skipped')
                    : outcome === 'decision'
                      ? L('決策點', 'Decision')
                      : L('執行', 'Runs')}
                </span>
              </span>
              <span className="muted small">{reason}</span>
            </div>
            {step.kind === 'decision' && step.decision?.options?.length && outcome !== 'skipped' ? (
              <div className="row" style={{ marginTop: 6 }}>
                {step.decision.options.map(opt => {
                  const active = (choices[step.id] || step.decision!.options[0]!.id) === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className={`btn small${active ? ' primary' : ''}`}
                      onClick={() => setChoices(prev => ({ ...prev, [step.id]: opt.id }))}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
