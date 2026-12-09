// 流程編輯器彈窗（頂部「跟 AI 討論」與地圖/清單/試跑切換、n8n 式流程圖主視區、右側步驟／AI 討論面板、儲存）
import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { api } from '../../../shared/api/api';
import { L, t } from '../../../shared/i18n';
import { confirmDialog } from '../../../shared/ui/confirm';
import { Modal } from '../../../shared/ui/modal';
import { Select } from '../../../shared/ui/select';
import { toast } from '../../../shared/ui/toast';
import { mergeAiProposalSteps } from '../flow-diagram';
import { validateFlowsDraft } from '../logic';
import { useSaveWorkflowConfig } from '../queries';
import type { ProjectWorkflowConfig, WorkflowFlowConfig, WorkflowStepConfig } from '../types';
import { FlowAiPanel, type AiPreviewState } from './flow-ai-panel';
import { FlowTemplatePicker } from './flow-template-picker';
import { WorkflowMapView } from './workflow-map-view';
import { WorkflowStepPanel } from './workflow-step-panel';
import { WorkflowTryRun } from './workflow-try-run';
import { WorkflowTypesModal } from './workflow-types-modal';
import './workflow-editor.css';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function makeConfigSnapshot(
  mode: 'configured' | 'auto',
  flows: WorkflowFlowConfig[],
  typeDefaults: Record<string, string | null>,
): string {
  return JSON.stringify({ mode, flows, typeDefaults });
}

export function WorkflowEditorModal({
  project,
  projectName,
  initialConfig,
  initialFlowId,
  initialStepId,
  onClose,
}: {
  project: string;
  projectName: string;
  initialConfig: ProjectWorkflowConfig;
  initialFlowId?: string | null;
  initialStepId?: string | null;
  onClose: () => void;
}) {
  const saveMutation = useSaveWorkflowConfig(project);
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<'configured' | 'auto'>(initialConfig.mode);
  const [flows, setFlows] = useState<WorkflowFlowConfig[]>(() => structuredClone(initialConfig.flows ?? []));
  const [typeDefaults, setTypeDefaults] = useState<Record<string, string | null>>(() => ({
    ...(initialConfig.typeDefaults ?? {}),
  }));
  const [savedRevision, setSavedRevision] = useState(initialConfig.revision);
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    makeConfigSnapshot(initialConfig.mode, initialConfig.flows ?? [], initialConfig.typeDefaults ?? {}),
  );
  const [viewMode, setViewMode] = useState<'list' | 'map' | 'try'>('map');
  const [typesModalOpen, setTypesModalOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPreview, setAiPreview] = useState<AiPreviewState | null>(null);
  const [importedSessionId, setImportedSessionId] = useState<string | null>(null);
  const [activeFlowId, setActiveFlowId] = useState(() => {
    if (initialFlowId && initialConfig.flows.some(f => f.id === initialFlowId)) return initialFlowId;
    return initialConfig.flows[0]?.id ?? '';
  });
  const [selectedStepId, setSelectedStepId] = useState<string | null>(() => {
    const startFlow =
      (initialFlowId ? initialConfig.flows.find(f => f.id === initialFlowId) : null) ??
      initialConfig.flows[0];
    if (initialStepId && startFlow?.steps.some(s => s.id === initialStepId)) return initialStepId;
    return startFlow?.steps[0]?.id ?? null;
  });
  const [templateFoldOpen, setTemplateFoldOpen] = useState(
    () => !(initialConfig.flows?.length && initialConfig.flows[0]?.steps.length),
  );
  const [error, setError] = useState('');

  const activeFlow = flows.find(f => f.id === activeFlowId) ?? flows[0] ?? null;
  const selectedStep = activeFlow?.steps.find(s => s.id === selectedStepId) ?? null;
  const dirty = useMemo(
    () => makeConfigSnapshot(mode, flows, typeDefaults) !== savedSnapshot,
    [mode, flows, typeDefaults, savedSnapshot],
  );
  const otherFlows = useMemo(
    () => flows.filter(f => f.id !== activeFlow?.id).map(f => ({ id: f.id, name: f.name })),
    [flows, activeFlow?.id],
  );

  function applyTemplateFlows(next: WorkflowFlowConfig[], replace: boolean) {
    const kept = replace ? [] : flows;
    const hasDefault = kept.some(f => f.isDefault && !f.emergency);
    const added = next.map(f => ({ ...f, isDefault: f.isDefault && !hasDefault }));
    setFlows([...kept, ...added]);
    setActiveFlowId(added[0]?.id ?? '');
    setSelectedStepId(added[0]?.steps[0]?.id ?? null);
    setMode('configured');
    setAiPreview(null);
    setTemplateFoldOpen(false);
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
    setAiPreview(null);
    setTemplateFoldOpen(true);
  }

  function addStep(kind: 'step' | 'decision', afterStepId?: string) {
    if (!activeFlow) return;
    const anchorId =
      afterStepId ??
      (selectedStepId && activeFlow.steps.some(s => s.id === selectedStepId)
        ? selectedStepId
        : activeFlow.steps[activeFlow.steps.length - 1]?.id);
    const id = makeId('step');
    const next: WorkflowStepConfig = {
      id,
      name: kind === 'decision' ? L('決策點', 'Decision') : L('新步驟', 'New step'),
      version: 2,
      ...(kind === 'decision' ? { kind: 'decision' as const } : {}),
      action: 'custom',
      scope: 'card',
      dependsOn: anchorId ? [anchorId] : [],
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
      const idx = anchorId ? f.steps.findIndex(s => s.id === anchorId) : -1;
      if (idx >= 0) {
        const copy = f.steps.slice();
        copy.splice(idx + 1, 0, next);
        return { ...f, steps: copy };
      }
      return { ...f, steps: [...f.steps, next] };
    });
    setSelectedStepId(id);
    setAiOpen(false);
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
    setAiPreview(null);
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

  function handleSelectStep(stepId: string) {
    if (!activeFlow?.steps.some(s => s.id === stepId)) return;
    setSelectedStepId(stepId);
    setAiOpen(false);
  }

  function handlePreviewProposal(preview: AiPreviewState | null) {
    setAiPreview(preview);
    if (preview) setViewMode('map');
  }

  function handleApplyAiPreview(applyMode: 'replace' | 'append' | 'no') {
    if (!activeFlow || !aiPreview) return;
    if (applyMode === 'no') {
      setAiPreview(null);
      return;
    }
    const merged = mergeAiProposalSteps(aiPreview.steps, applyMode, activeFlow.steps);
    updateFlow(activeFlow.id, f => ({
      ...f,
      steps: merged,
      ...(aiPreview.next ? { after: aiPreview.next } : {}),
    }));
    setMode('configured');
    setSelectedStepId(merged[0]?.id ?? null);
    setImportedSessionId(aiPreview.sessionId);
    setAiPreview(null);
    api(`/api/projects/${encodeURIComponent(project)}/flow-ai/imported`, {
      method: 'POST',
      body: { sessionId: aiPreview.sessionId },
    }).catch(() => {});
  }

  async function persistWorkflow(closeAfter: boolean): Promise<boolean> {
    setError('');
    if (mode === 'configured') {
      const err = validateFlowsDraft(flows);
      if (err) {
        setError(err);
        return false;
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
      baseRevision: savedRevision,
    } as Record<string, unknown>;
    for (const k of ['flowV2', 'textContext', 'canEditFlows', 'reviewCandidates']) delete payload[k];
    try {
      const savedConfig = await saveMutation.mutateAsync(payload as unknown as ProjectWorkflowConfig);
      if (typeof savedConfig?.revision === 'number') setSavedRevision(savedConfig.revision);
      // 存了新版流程就把這個專案切到新版（不用另外開開關）
      if (!initialConfig.flowV2 && normalizedFlows.some(f => f.steps.some(s => s.version === 2))) {
        await api(`/api/projects/${encodeURIComponent(project)}/flow-v2`, {
          method: 'PUT',
          body: { on: true },
        });
        await queryClient.invalidateQueries({ queryKey: ['workflow-config', project] });
      }
      if (importedSessionId) {
        api(`/api/projects/${encodeURIComponent(project)}/flow-ai/saved`, {
          method: 'POST',
          body: { sessionId: importedSessionId },
        }).catch(() => {});
        setImportedSessionId(null);
      }
      setSavedSnapshot(makeConfigSnapshot(mode, flows, typeDefaults));
      void queryClient.invalidateQueries({ queryKey: ['flow-ext', project] });
      toast(t('已儲存流程'));
      if (closeAfter) onClose();
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    }
  }

  const sideOpen = aiOpen || !!selectedStep;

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
            onClick={() => void persistWorkflow(true)}
          >
            {saveMutation.isPending ? t('儲存中…') : t('儲存')}
          </button>
        </>
      }
    >
      <div className="wf-editor-root stack" data-testid="workflow-editor-modal">
        <div className="wf-topbar">
          <div className="wf-topbar-left workflow-flow-list">
            <label className="wf-mode-inline">
              <span>{L('模式', 'Mode')}</span>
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
                    setAiPreview(null);
                  }}
                >
                  {f.name}
                </button>
              ))}
            </nav>
            <button type="button" className="btn small" onClick={addFlow}>
              {L('＋ 新增流程', '+ Add flow')}
            </button>
            <button
              type="button"
              className="btn small wf-ai-btn"
              aria-pressed={aiOpen}
              data-testid="flow-ai-open"
              onClick={() => setAiOpen(prev => !prev)}
            >
              {L('💬 跟 AI 討論', '💬 Chat with AI')}
            </button>
          </div>

          <div className="wf-topbar-right">
            <div className="wf-seg" role="group" aria-label={L('檢視模式', 'View mode')}>
              <button
                type="button"
                aria-pressed={viewMode === 'map'}
                data-testid="wf-view-map"
                onClick={() => setViewMode('map')}
              >
                {L('地圖', 'Map')}
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'list'}
                data-testid="wf-view-list"
                onClick={() => setViewMode('list')}
              >
                {L('清單', 'List')}
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'try'}
                data-testid="wf-view-try"
                onClick={() => setViewMode('try')}
              >
                {L('試跑', 'Try run')}
              </button>
            </div>
            {activeFlow && (
              <button
                type="button"
                className="btn small"
                data-testid="wf-types-btn"
                onClick={() => setTypesModalOpen(true)}
              >
                {L('套用卡片類型', 'Card types')}
              </button>
            )}
          </div>
        </div>

        {activeFlow ? (
          <>
            <div className="wf-meta-strip">
              <label className="wf-flow-name-inline">
                <span>{L('流程名稱', 'Flow name')}</span>
                <input
                  value={activeFlow.name}
                  maxLength={60}
                  onChange={e => updateFlow(activeFlow.id, f => ({ ...f, name: e.target.value }))}
                />
              </label>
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
              <button
                type="button"
                className="btn small danger-outline"
                data-wf-remove-flow=""
                onClick={() => void confirmRemoveFlow()}
              >
                {L('移除流程', 'Remove flow')}
              </button>
            </div>

            <div className={`wf-workspace${sideOpen ? '' : ' solo'}`}>
              <div className="stack">
                {viewMode === 'map' && (
                  <WorkflowMapView
                    project={project}
                    flowId={activeFlow.id}
                    steps={activeFlow.steps}
                    selectedStepId={selectedStepId}
                    aiPreviewSteps={aiPreview?.steps ?? null}
                    aiPreviewHide={aiPreview?.hide}
                    aiPreviewExtra={aiPreview?.extra}
                    aiPreviewStepsSame={aiPreview?.stepsSame}
                    onToggleAiPreview={show => setAiPreview(prev => (prev ? { ...prev, hide: !show } : prev))}
                    onApplyAiPreview={handleApplyAiPreview}
                    onSelectStep={handleSelectStep}
                    onMakeParallel={makeParallel}
                    onAddAfter={afterId => addStep('step', afterId)}
                    onAddFirst={() => addStep('step')}
                    onOpenAi={() => setAiOpen(true)}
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
                          <button
                            type="button"
                            className="link"
                            data-step-id={s.id}
                            onClick={() => handleSelectStep(s.id)}
                          >
                            <span>
                              {`${idx + 1} · ${s.name}`}
                              {s.hooks?.length ? ' 🔔' : ''}
                            </span>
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
                            onClick={() => void confirmRemoveStep(s)}
                          >
                            ×
                          </button>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </div>

              {sideOpen && (
                <aside className="wf-side-card stack">
                  {aiOpen ? (
                    <FlowAiPanel
                      project={project}
                      flowId={activeFlow.id}
                      dirty={dirty}
                      currentSteps={activeFlow.steps}
                      otherFlows={otherFlows}
                      currentAfter={activeFlow.after ?? null}
                      onSaveBeforeChat={() => persistWorkflow(false)}
                      onPreviewProposal={handlePreviewProposal}
                      onClose={() => setAiOpen(false)}
                    />
                  ) : selectedStep ? (
                    <>
                      <fieldset className="stack">
                        <legend>{selectedStep.name}</legend>
                        <WorkflowStepPanel
                          project={project}
                          step={selectedStep}
                          allSteps={activeFlow.steps}
                          skillCatalog={initialConfig.textContext?.skills}
                          flowV2={!!initialConfig.flowV2}
                          onChange={patch => updateStep(selectedStep.id, patch)}
                        />
                      </fieldset>
                      <div className="wf-step-actions row">
                        <button
                          type="button"
                          className="btn small"
                          onClick={() => moveStep(selectedStep.id, -1)}
                        >
                          {L('上移', 'Move up')}
                        </button>
                        <button
                          type="button"
                          className="btn small"
                          onClick={() => moveStep(selectedStep.id, 1)}
                        >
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
                  ) : null}
                </aside>
              )}
            </div>

            <details
              className="wf-template-fold"
              open={templateFoldOpen}
              onToggle={e => setTemplateFoldOpen((e.currentTarget as HTMLDetailsElement).open)}
            >
              <summary>{L('套用常見範本', 'Apply a template')}</summary>
              <FlowTemplatePicker
                project={project}
                hasFlows={flows.length > 0}
                onApply={applyTemplateFlows}
              />
            </details>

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
          </>
        ) : (
          <div className={`wf-workspace${aiOpen ? '' : ' solo'}`}>
            <div className="stack">
              <FlowTemplatePicker project={project} hasFlows={false} onApply={applyTemplateFlows} />
            </div>
            {aiOpen && (
              <aside className="wf-side-card stack">
                <FlowAiPanel
                  project={project}
                  flowId={null}
                  dirty={dirty}
                  currentSteps={[]}
                  otherFlows={[]}
                  currentAfter={null}
                  onSaveBeforeChat={() => persistWorkflow(false)}
                  onPreviewProposal={handlePreviewProposal}
                  onClose={() => setAiOpen(false)}
                />
              </aside>
            )}
          </div>
        )}

        <p className="muted small wf-mode-hint">
          {L(
            '選擇 AI 自己判斷時，AI 依卡片需求決定如何處理。',
            'When AI decides, it chooses how to handle each card based on its requirements.',
          )}
        </p>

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
