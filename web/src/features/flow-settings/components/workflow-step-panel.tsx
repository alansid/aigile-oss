// 流程編輯器右側步驟屬性面板：前置依賴、決策點選項、審查規則、自動步驟綁定
import { L, t } from '../../../shared/i18n';
import { useParticipants } from '../../../shared/api/queries';
import { Select } from '../../../shared/ui/select';
import { ownerFromValue, ownerOptions, ownerValue } from '../owner-options';
import type { FlowReviewConfig, WorkflowSkill, WorkflowStepConfig } from '../types';
import { WorkflowStepSkills } from './workflow-step-skills';
import { WorkflowStepConnection } from './workflow-step-connection';
import { WorkflowStepNotifications } from './workflow-step-notifications';

const DEFAULT_REVIEW: FlowReviewConfig = {
  skipWhen: 'never',
  who: 'any',
  need: 1,
  needHuman: false,
  differ: 'any',
};

export function WorkflowStepPanel({
  project,
  step,
  allSteps,
  skillCatalog,
  flowV2 = false,
  onChange,
}: {
  project: string;
  step: WorkflowStepConfig;
  allSteps: WorkflowStepConfig[];
  skillCatalog?: WorkflowSkill[];
  flowV2?: boolean;
  onChange: (patch: Partial<WorkflowStepConfig>) => void;
}) {
  const people = useParticipants().data ?? [];
  const owners = step.assignees?.length ? step.assignees : [step.assignee];
  const otherSteps = allSteps.filter(s => s.id !== step.id);
  const review = step.review ?? null;

  function toggleDep(depId: string) {
    const has = step.dependsOn.includes(depId);
    onChange({
      dependsOn: has ? step.dependsOn.filter(d => d !== depId) : [...step.dependsOn, depId],
    });
  }

  function updateOption(idx: number, patch: { label?: string; end?: boolean }) {
    if (!step.decision) return;
    const options = step.decision.options.map((o, i) => (i === idx ? { ...o, ...patch } : o));
    onChange({ decision: { ...step.decision, options } });
  }

  function addOption() {
    if (!step.decision) return;
    const id = `opt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    onChange({
      decision: {
        ...step.decision,
        options: [...step.decision.options, { id, label: L('新選項', 'New option') }],
      },
    });
  }

  function removeOption(idx: number) {
    if (!step.decision) return;
    onChange({
      decision: {
        ...step.decision,
        options: step.decision.options.filter((_, i) => i !== idx),
      },
    });
  }

  return (
    <div className="stack" data-testid="workflow-step-panel">
      <h4>{L('編輯步驟', 'Edit step')}</h4>
      <label>
        {L('步驟名稱', 'Step name')}
        <input value={step.name} maxLength={60} onChange={e => onChange({ name: e.target.value })} />
      </label>

      <label>
        {L('範圍', 'Scope')}
        <Select
          label={L('範圍', 'Scope')}
          value={step.scope ?? 'card'}
          options={[
            { value: 'card', label: L('每張卡', 'Per card'), keep: true },
            { value: 'batch', label: L('一批一起上線', 'Released together'), keep: true },
          ]}
          onChange={v => onChange({ scope: v as 'card' | 'batch' })}
        />
      </label>

      <div className="field" data-testid="step-owner">
        <span>{L('負責', 'Owner')}</span>
        <Select
          label={L('負責', 'Owner')}
          member
          value={ownerValue(owners[0] ?? step.assignee)}
          options={ownerOptions(people, project, owners)}
          onChange={v => onChange({ assignee: ownerFromValue(v), assignees: undefined })}
        />
        {owners.length > 1 && (
          <span className="muted small">
            {L(
              '這一步原本指定了多位；改選會換成這一位。',
              'This step had several owners; picking one replaces them.',
            )}
          </span>
        )}
      </div>

      {otherSteps.length > 0 && (
        <fieldset className="stack">
          <legend className="small">{L('前置步驟', 'Depends on')}</legend>
          <div className="fa-fields">
            {otherSteps.map(other => (
              <label key={other.id} className="chk small">
                <input
                  type="checkbox"
                  checked={step.dependsOn.includes(other.id)}
                  onChange={() => toggleDep(other.id)}
                />{' '}
                {other.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {step.kind === 'decision' && step.decision ? (
        <fieldset className="stack">
          <legend className="small">{L('決策選項', 'Decision options')}</legend>
          {step.decision.options.map((opt, idx) => (
            <div key={opt.id} className="row">
              <input
                value={opt.label}
                maxLength={40}
                onChange={e => updateOption(idx, { label: e.target.value })}
              />
              <label className="chk small">
                <input
                  type="checkbox"
                  checked={!!opt.end}
                  onChange={e => updateOption(idx, { end: e.target.checked })}
                />{' '}
                {L('結束', 'End')}
              </label>
              {step.decision!.options.length > 2 && (
                <button type="button" className="btn small danger-outline" onClick={() => removeOption(idx)}>
                  ×
                </button>
              )}
            </div>
          ))}
          <div>
            <button type="button" className="btn small" onClick={addOption}>
              {L('＋ 選項', '+ Option')}
            </button>
          </div>
        </fieldset>
      ) : (
        <>
          <label>
            {L('完成方式', 'Completion')}
            <Select
              label={L('完成方式', 'Completion')}
              value={step.completion ?? 'manual'}
              options={[
                { value: 'manual', label: L('手動標完成', 'Marked done'), keep: true },
                { value: 'reviewPassed', label: L('審查通過', 'Review passed'), keep: true },
                { value: 'acceptancePassed', label: L('驗收通過', 'Check passed'), keep: true },
                { value: 'testsPassed', label: L('測試通過', 'All tests pass'), keep: true },
                { value: 'shaReported', label: L('回報 SHA', 'Reports SHA'), keep: true },
                { value: 'diffUploaded', label: L('比較已上傳（腳本）', 'Comparison uploaded'), keep: true },
                { value: 'written', label: L('自己寫一句…', 'Written…'), keep: true },
              ]}
              onChange={v => onChange({ completion: v })}
            />
          </label>

          {step.completion === 'written' && (
            <label>
              {L('完成條件文字', 'Completion condition')}
              <input
                maxLength={200}
                value={step.completionText ?? ''}
                onChange={e => onChange({ completionText: e.target.value })}
              />
            </label>
          )}

          <label className="small flow-chk">
            <input
              type="checkbox"
              checked={!!review}
              onChange={e => onChange({ review: e.target.checked ? { ...DEFAULT_REVIEW } : null })}
            />
            <span>{L('這一步標完成後要審查', 'Require review after completion')}</span>
          </label>
          {review && (
            <p className="muted small" data-testid="review-fixed-rule">
              🔒{' '}
              {L(
                '固定規則：審查者不能是作者，每個專案都一樣。',
                'Fixed rule: the reviewer cannot be the author, in every project.',
              )}
            </p>
          )}

          {review && (
            <div className="two-col">
              <label>
                {L('誰審', 'Reviewers')}
                <Select
                  label={L('誰審', 'Reviewers')}
                  value={review.who}
                  options={[
                    { value: 'any', label: L('人或 AI', 'People or AI'), keep: true },
                    { value: 'ai', label: L('只有 AI', 'AI only'), keep: true },
                    { value: 'human', label: L('只有人', 'People only'), keep: true },
                    { value: 'roles', label: L('指定角色', 'Chosen roles'), keep: true },
                    { value: 'members', label: L('指定成員', 'Chosen members'), keep: true },
                  ]}
                  onChange={v => onChange({ review: { ...review, who: v as FlowReviewConfig['who'] } })}
                />
              </label>
              <label>
                {L('需要幾位', 'Approvals needed')}
                <Select
                  label={L('需要幾位', 'Approvals needed')}
                  value={String(review.need)}
                  options={[
                    { value: '1', label: '1', keep: true },
                    { value: '2', label: '2', keep: true },
                  ]}
                  onChange={v => onChange({ review: { ...review, need: Number(v) } })}
                />
              </label>
            </div>
          )}
        </>
      )}

      <label>
        {L('步驟說明', 'Step notes')}
        <textarea
          rows={3}
          maxLength={500}
          value={step.notes ?? ''}
          onChange={e => onChange({ notes: e.target.value })}
        />
      </label>

      <label className="small flow-chk">
        <input
          type="checkbox"
          checked={!!step.approval?.required}
          onChange={e => onChange({ approval: { required: e.target.checked } })}
        />
        <span>{L('這一步要人同意', 'Needs human approval')}</span>
      </label>

      {!step.auto && step.kind !== 'decision' && skillCatalog && (
        <WorkflowStepSkills
          key={`skills-${step.id}`}
          step={step}
          catalog={skillCatalog}
          onChange={onChange}
        />
      )}

      {step.version === 2 &&
      step.kind !== 'decision' &&
      step.action === 'custom' &&
      step.scope !== 'batch' ? (
        <WorkflowStepConnection
          key={`connection-${step.id}`}
          project={project}
          step={step}
          onChange={onChange}
        />
      ) : (
        step.auto && (
          <p className="muted small">
            {t('自動步驟')}：{step.auto.type}
          </p>
        )
      )}

      {(step.version === 2 || flowV2) && (
        <WorkflowStepNotifications
          key={`notify-${step.id}`}
          project={project}
          step={step}
          onChange={onChange}
        />
      )}
    </div>
  );
}
