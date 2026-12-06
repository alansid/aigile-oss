// 流程編輯器彈窗（多條流程切換、步驟新增／排序／刪除、決策點／審查／文字規則編輯、儲存）
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../../shared/api/api';
import { L, t } from '../../../shared/i18n';
import { confirmDialog } from '../../../shared/ui/confirm';
import { Modal } from '../../../shared/ui/modal';
import { Select } from '../../../shared/ui/select';
import { toast } from '../../../shared/ui/toast';
import { validateFlowsDraft } from '../logic';
import { useSaveWorkflowConfig } from '../queries';
import type { ProjectWorkflowConfig, WorkflowFlowConfig, WorkflowStepConfig } from '../types';
import { FlowTemplatePicker } from './flow-template-picker';
import { WorkflowMapView } from './workflow-map-view';
import { WorkflowStepPanel } from './workflow-step-panel';
import { WorkflowTryRun } from './workflow-try-run';
import { WorkflowTypesModal } from './workflow-types-modal';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function WorkflowEditorModal({
  project,
  projectName,
  initialConfig,
  onClose,
}: {
  project: string;
  projectName: string;
  initialConfig: ProjectWorkflowConfig;
  onClose: () => void;
}) {
  const saveMutation = useSaveWorkflowConfig(project);
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<'configured' | 'auto'>(initialConfig.mode);
  const [flows, setFlows] = useState<WorkflowFlowConfig[]>(() => structuredClone(initialConfig.flows ?? []));
  const [typeDefaults, setTypeDefaults] = useState<Record<string, string | null>>(() => ({
    ...(initialConfig.typeDefaults ?? {}),
  }));
  const [viewMode, setViewMode] = useState<'list' | 'map' | 'try'>('map');
  const [typesModalOpen, setTypesModalOpen] = useState(false);
  const [activeFlowId, setActiveFlowId] = useState(initialConfig.flows[0]?.id ?? '');
  const [selectedStepId, setSelectedStepId] = useState<string | null>(
    initialConfig.flows[0]?.steps[0]?.id ?? null,
  );
  const [error, setError] = useState('');

  const activeFlow = flows.find(f => f.id === activeFlowId) ?? flows[0] ?? null;
  const selectedStep = activeFlow?.steps.find(s => s.id === selectedStepId) ?? null;

  function applyTemplateFlows(next: WorkflowFlowConfig[], replace: boolean) {
    const kept = replace ? [] : flows;
    const hasDefault = kept.some(f => f.isDefault && !f.emergency);
    const added = next.map(f => ({ ...f, isDefault: f.isDefault && !hasDefault }));
    setFlows([...kept, ...added]);
    setActiveFlowId(added[0]?.id ?? '');
    setSelectedStepId(added[0]?.steps[0]?.id ?? null);
    setMode('configured');
  }

  function updateFlow(flowId: string, updater: (f: WorkflowFlowConfig) => WorkflowFlowConfig) {
    setFlows(prev => prev.map(f => (f.id === flowId ? updater(f) : f)));
  }

  function updateStep(stepId: string, patch: Partial<WorkflowStepConfig>) {
    if (!activeFlow) return;
    updateFlow(activeFlow.id, f => ({
      ...f,
      steps: f.steps.map(s => (s.id === stepId ? { ...s, ...patch } : s)),
    }));
  }

  function addFlow() {
    const id = makeId('flow');
    const next: WorkflowFlowConfig = {
      id,
      name: L('新流程', 'New workflow'),
      emergency: false,
      isDefault: flows.length === 0,
      cardTypes: ['工作'],
      steps: [],
    };
    setFlows(prev => [...prev, next]);
    setActiveFlowId(id);
    setSelectedStepId(null);
  }

  function addStep(kind: 'step' | 'decision') {
    if (!activeFlow) return;
    const prevStep = activeFlow.steps[activeFlow.steps.length - 1];
    const id = makeId('step');
    const next: WorkflowStepConfig = {
      id,
      name: kind === 'decision' ? L('決策點', 'Decision') : L('新步驟', 'New step'),
      version: 2,
      ...(kind === 'decision' ? { kind: 'decision' as const } : {}),
      action: 'custom',
      scope: 'card',
      dependsOn: prevStep ? [prevStep.id] : [],
      assignee: { kind: 'role', id: 'PG' },
      completion: 'manual',
      approval: { required: false, count: 1, eligibleIds: [], allowAuthor: false },
      ...(kind === 'decision'
        ? {
            decision: {
              who: [{ kind: 'role', id: 'PO' }],
              options: [
                { id: makeId('opt'), label: L('是', 'Yes') },
                { id: makeId('opt'), label: L('否', 'No'), end: true },
              ],
            },
          }
        : {}),
    };
    updateFlow(activeFlow.id, f => {
      const idx = selectedStepId ? f.steps.findIndex(s => s.id === selectedStepId) : -1;
      if (idx >= 0) {
        const copy = f.steps.slice();
        copy.splice(idx + 1, 0, next);
        return { ...f, steps: copy };
      }
      return { ...f, steps: [...f.steps, next] };
    });
    setSelectedStepId(id);
  }

  async function confirmRemoveFlow() {
    if (!activeFlow) return;
    const ok = await confirmDialog({
      title: L('移除流程？', 'Remove flow?'),
      message: L(
        `移除流程「${activeFlow.name}」？存檔前都還能取消。`,
        `Remove flow "${activeFlow.name}"? You can still cancel until you save.`,
      ),
      confirmText: L('移除', 'Remove'),
      cancelText: L('取消', 'Cancel'),
      danger: true,
    });
    if (!ok) return;
    setFlows(prev => prev.filter(f => f.id !== activeFlow.id));
    setSelectedStepId(null);
  }

  async function confirmRemoveStep(step: WorkflowStepConfig) {
    const ok = await confirmDialog({
      title: L('移除步驟？', 'Remove step?'),
      message: L(
        `移除步驟「${step.name}」？存檔前都還能取消。`,
        `Remove step "${step.name}"? You can still cancel until you save.`,
      ),
      confirmText: L('移除', 'Remove'),
      cancelText: L('取消', 'Cancel'),
      danger: true,
    });
    if (ok) removeStep(step.id);
  }

  function removeStep(stepId: string) {
    if (!activeFlow) return;
    updateFlow(activeFlow.id, f => ({
      ...f,
      steps: f.steps
        .filter(s => s.id !== stepId)
        .map(s => ({ ...s, dependsOn: s.dependsOn.filter(d => d !== stepId) })),
    }));
    if (selectedStepId === stepId) setSelectedStepId(null);
  }

  function moveStep(stepId: string, dir: -1 | 1) {
    if (!activeFlow) return;
    updateFlow(activeFlow.id, f => {
      const idx = f.steps.findIndex(s => s.id === stepId);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= f.steps.length) return f;
      const copy = f.steps.slice();
      [copy[idx], copy[target]] = [copy[target], copy[idx]];
      return { ...f, steps: copy };
    });
  }

  function makeParallel(draggedId: string, targetId: string) {
    if (!activeFlow) return;
    const target = activeFlow.steps.find(s => s.id === targetId);
    if (!target) return;
    updateStep(draggedId, { dependsOn: target.dependsOn.filter(d => d !== draggedId) });
  }

  async function handleSave() {
    setError('');
    if (mode === 'configured') {
      const err = validateFlowsDraft(flows);
      if (err) {
        setError(err);
        return;
      }
    }
    const normalizedFlows = flows.map(f => {
      const rest = { ...f } as Record<string, unknown>;
      delete rest.collection;
      delete rest.next;
      const after = f.after
        ? {
            ...(f.after.title?.trim() ? { title: f.after.title.trim() } : {}),
            ...(f.after.titleIncludes?.trim() ? { titleIncludes: f.after.titleIncludes.trim() } : {}),
            ...(f.after.type ? { type: f.after.type } : {}),
            ...(f.after.flowId ? { flowId: f.after.flowId } : {}),
          }
        : undefined;
      return {
        ...rest,
        emergency: f.emergency ?? false,
        isDefault: f.isDefault ?? false,
        ...(after ? { after } : {}),
        steps: f.steps.map(s => {
          const nextStep: WorkflowStepConfig = {
            ...s,
            approval: {
              required: s.approval?.required ?? false,
              count: s.approval?.count ?? 1,
              eligibleIds: s.approval?.eligibleIds ?? [],
              allowAuthor: s.approval?.allowAuthor ?? false,
            },
          };
          if (nextStep.kind !== 'decision') delete nextStep.kind;
          return nextStep;
        }),
      };
    });
    const payload = {
      ...initialConfig,
      mode,
      flows: normalizedFlows,
      typeDefaults,
      baseRevision: initialConfig.revision,
    } as Record<string, unknown>;
    for (const k of ['flowV2', 'textContext', 'canEditFlows', 'reviewCandidates']) delete payload[k];
    try {
      await saveMutation.mutateAsync(payload as unknown as ProjectWorkflowConfig);
      // 存了新版流程就把這個專案切到新版（不用另外開開關）
      if (!initialConfig.flowV2 && normalizedFlows.some(f => f.steps.some(s => s.version === 2))) {
        await api(`/api/projects/${encodeURIComponent(project)}/flow-v2`, {
          method: 'PUT',
          body: { on: true },
        });
        await queryClient.invalidateQueries({ queryKey: ['workflow-config', project] });
      }
      toast(t('已儲存流程'));
      onClose();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Modal
      title={`${L('流程', 'Flow')} · ${projectName}`}
      size="change-modal workflow-form workflow-editor-modal"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" data-close="" onClick={onClose}>
            {t('取消')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={saveMutation.isPending}
            data-workflow-save=""
            data-testid="workflow-editor-save"
            onClick={() => void handleSave()}
          >
            {saveMutation.isPending ? t('儲存中…') : t('儲存')}
          </button>
        </>
      }
    >
      <div className="stack" data-testid="workflow-editor-modal">
        <FlowTemplatePicker project={project} hasFlows={flows.length > 0} onApply={applyTemplateFlows} />
        <div className="row">
          <label>
            {L('模式', 'Mode')}{' '}
            <Select
              label={L('模式', 'Mode')}
              value={mode}
              options={[
                { value: 'configured', label: L('照下面設定的流程', 'Configured workflow'), keep: true },
                { value: 'auto', label: L('AI 自己判斷', 'Let AI decide'), keep: true },
              ]}
              onChange={v => setMode(v as 'configured' | 'auto')}
            />
          </label>
        </div>
        <p className="muted small">
          {L(
            '選擇 AI 自己判斷時，AI 依卡片需求決定如何處理。',
            'When AI decides, it chooses how to handle each card based on its requirements.',
          )}
        </p>

        <div className="row wrap workflow-flow-list">
          <nav className="row wrap" role="tablist" aria-label={L('流程清單', 'Flows')}>
            {flows.map(f => (
              <button
                key={f.id}
                type="button"
                role="tab"
                className={`btn small${activeFlow?.id === f.id ? ' primary' : ''}`}
                aria-selected={activeFlow?.id === f.id}
                aria-current={activeFlow?.id === f.id ? 'true' : undefined}
                onClick={() => {
                  setActiveFlowId(f.id);
                  setSelectedStepId(f.steps[0]?.id ?? null);
                }}
              >
                {f.name}
              </button>
            ))}
          </nav>
          <button type="button" className="btn small" onClick={addFlow}>
            {L('＋ 新增流程', '+ Add flow')}
          </button>
        </div>

        {activeFlow && (
          <div className="two-col">
            <div className="stack">
              <div className="row">
                <label className="grow">
                  {L('流程名稱', 'Flow name')}
                  <input
                    value={activeFlow.name}
                    maxLength={60}
                    onChange={e => updateFlow(activeFlow.id, f => ({ ...f, name: e.target.value }))}
                  />
                </label>
                <button
                  type="button"
                  className="btn small danger-outline"
                  data-wf-remove-flow=""
                  onClick={() => void confirmRemoveFlow()}
                >
                  {L('移除流程', 'Remove flow')}
                </button>
              </div>

              <details className="wf-settings">
                <summary>{L('流程設定', 'Flow settings')}</summary>
                <div className="stack">
                  <label className="wf-switch">
                    <span>{L('緊急流程', 'Urgent flow')}</span>
                    <input
                      type="checkbox"
                      role="switch"
                      checked={!!activeFlow.emergency}
                      onChange={e => updateFlow(activeFlow.id, f => ({ ...f, emergency: e.target.checked }))}
                    />
                  </label>
                  <div className="fe-f fe-stage" data-flow-parent-settings="">
                    <label className="wf-switch">
                      <span>
                        <span>{L('請人選母卡', 'Ask someone to pick a parent')}</span>
                        <small className="muted">
                          {L(
                            '讓人選現有母卡或開新的；沒有自動掛入',
                            'Pick an existing parent or create a new one; no auto-attach',
                          )}
                        </small>
                      </span>
                      <input
                        type="checkbox"
                        role="switch"
                        checked={!!activeFlow.after}
                        onChange={e =>
                          updateFlow(activeFlow.id, f => ({
                            ...f,
                            after: e.target.checked ? f.after || {} : undefined,
                          }))
                        }
                      />
                    </label>
                    {activeFlow.after && (
                      <div className="stack">
                        <label className="field">
                          <span>{L('候選母卡標題包含（選填）', 'Parent title contains (optional)')}</span>
                          <input
                            type="text"
                            maxLength={100}
                            value={activeFlow.after.titleIncludes || ''}
                            onChange={e =>
                              updateFlow(activeFlow.id, f => ({
                                ...f,
                                after: { ...(f.after || {}), titleIncludes: e.target.value },
                              }))
                            }
                          />
                        </label>
                        <label className="field">
                          <span>{L('新母卡預填標題（選填）', 'Title for a new parent (optional)')}</span>
                          <input
                            type="text"
                            maxLength={100}
                            value={activeFlow.after.title || ''}
                            onChange={e =>
                              updateFlow(activeFlow.id, f => ({
                                ...f,
                                after: { ...(f.after || {}), title: e.target.value },
                              }))
                            }
                          />
                        </label>
                        <label className="field">
                          <span>{L('母卡類型（選填）', 'Parent type (optional)')}</span>
                          <Select
                            label={L('母卡類型（選填）', 'Parent type (optional)')}
                            value={activeFlow.after.type || ''}
                            options={[
                              { value: '', label: L('不限', 'Any'), keep: true },
                              { value: '工作', label: L('工作', 'Work'), keep: true },
                              { value: '阻塞', label: L('阻塞', 'Blocker'), keep: true },
                            ]}
                            onChange={v =>
                              updateFlow(activeFlow.id, f => ({
                                ...f,
                                after: { ...(f.after || {}), type: v || undefined },
                              }))
                            }
                          />
                        </label>
                      </div>
                    )}
                  </div>
                </div>
              </details>

              <div className="wf-add-row row wrap">
                <button type="button" className="btn small" data-wf-add="" onClick={() => addStep('step')}>
                  {L('＋ 新增步驟', '＋ Add step')}
                </button>
                {selectedStep && (
                  <small className="muted">
                    {L(`加在「${selectedStep.name}」後面`, `Adds after "${selectedStep.name}"`)}
                  </small>
                )}
              </div>

              <div className="wf-section stack">
                <div className="row">
                  <button
                    type="button"
                    className={`btn small${viewMode === 'map' ? ' primary' : ''}`}
                    data-testid="wf-view-map"
                    onClick={() => setViewMode('map')}
                  >
                    {L('地圖', 'Map')}
                  </button>
                  <button
                    type="button"
                    className={`btn small${viewMode === 'list' ? ' primary' : ''}`}
                    data-testid="wf-view-list"
                    onClick={() => setViewMode('list')}
                  >
                    {L('清單', 'List')}
                  </button>
                  <button
                    type="button"
                    className={`btn small${viewMode === 'try' ? ' primary' : ''}`}
                    data-testid="wf-view-try"
                    onClick={() => setViewMode('try')}
                  >
                    {L('試跑', 'Try run')}
                  </button>
                  <button
                    type="button"
                    className="btn small"
                    data-testid="wf-types-btn"
                    onClick={() => setTypesModalOpen(true)}
                  >
                    {L('套用卡片類型', 'Card types')}
                  </button>
                </div>

                <div className="stack">
                  {activeFlow.steps.map((s, idx) => (
                    <button
                      key={s.id}
                      type="button"
                      className={`btn small${selectedStepId === s.id ? ' primary' : ''}`}
                      data-step-id={s.id}
                      onClick={() => setSelectedStepId(s.id)}
                    >
                      {`${idx + 1} · ${s.name}`}
                    </button>
                  ))}
                </div>
              </div>

              {viewMode === 'map' && (
                <WorkflowMapView
                  steps={activeFlow.steps}
                  selectedStepId={selectedStepId}
                  onSelectStep={setSelectedStepId}
                  onMakeParallel={makeParallel}
                />
              )}

              {viewMode === 'try' && <WorkflowTryRun steps={activeFlow.steps} />}

              {viewMode === 'list' && (
                <ol className="settings-workflow-steps">
                  {activeFlow.steps.map((s, idx) => (
                    <li
                      key={s.id}
                      className={selectedStepId === s.id ? 'selected' : ''}
                      data-testid={`wf-step-${s.id}`}
                    >
                      <div className="row">
                        <button type="button" className="link" onClick={() => setSelectedStepId(s.id)}>
                          {idx + 1}. {s.name}
                        </button>
                        <button
                          type="button"
                          className="btn small"
                          disabled={idx === 0}
                          onClick={() => moveStep(s.id, -1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="btn small"
                          disabled={idx === activeFlow.steps.length - 1}
                          onClick={() => moveStep(s.id, 1)}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className="btn small danger-outline"
                          onClick={() => removeStep(s.id)}
                        >
                          ×
                        </button>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>

            <aside className="stack">
              {selectedStep ? (
                <>
                  <fieldset className="stack">
                    <legend>{selectedStep.name}</legend>
                    <WorkflowStepPanel
                      step={selectedStep}
                      allSteps={activeFlow.steps}
                      onChange={patch => updateStep(selectedStep.id, patch)}
                    />
                  </fieldset>
                  <div className="wf-step-actions row">
                    <button type="button" className="btn small" onClick={() => moveStep(selectedStep.id, -1)}>
                      {L('上移', 'Move up')}
                    </button>
                    <button type="button" className="btn small" onClick={() => moveStep(selectedStep.id, 1)}>
                      {L('下移', 'Move down')}
                    </button>
                    <span className="grow" />
                    <button
                      type="button"
                      className="btn small danger-outline"
                      data-wf-remove-step=""
                      onClick={() => void confirmRemoveStep(selectedStep)}
                    >
                      {L('移除步驟', 'Remove step')}
                    </button>
                  </div>
                </>
              ) : (
                <p className="muted small">{L('點左側步驟進行編輯', 'Select a step to edit')}</p>
              )}
            </aside>
          </div>
        )}

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>

      {typesModalOpen && activeFlow && (
        <WorkflowTypesModal
          flow={activeFlow}
          typeDefaults={typeDefaults}
          onApply={setTypeDefaults}
          onClose={() => setTypesModalOpen(false)}
        />
      )}
    </Modal>
  );
}
