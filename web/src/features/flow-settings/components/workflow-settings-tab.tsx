// 專案設定「流程」分頁：顯示模式、流程清單與步驟摘要（每張卡／一批一起上線、平行步驟、展開步驟說明）、開編輯器與程式庫設定
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../../shared/api/api';
import { useParticipants } from '../../../shared/api/queries';
import { L, t } from '../../../shared/i18n';
import { confirmDialog } from '../../../shared/ui/confirm';
import { toast } from '../../../shared/ui/toast';
import { SYSTEM_ACTIONS, groupParallelSteps, stepScopeOf } from '../logic';
import { useWorkflowConfig } from '../queries';
import { ownerLabel } from '../owner-options';
import type { FlowOwnerRef, ProjectWorkflowConfig, WorkflowFlowConfig, WorkflowStepConfig } from '../types';
import { RepoEditorModal } from './repo-editor-modal';
import { WorkflowEditorModal } from './workflow-editor-modal';
import { ReviewSharedFold } from '../../settings/components/review-shared';

const DONE_LABEL: Record<string, [string, string]> = {
  manual: ['手動標完成', 'Marked done'],
  reviewPassed: ['審查通過', 'Review passed'],
  acceptancePassed: ['驗收通過', 'Check passed'],
  testsPassed: ['測試通過', 'All tests pass'],
  shaReported: ['回報 SHA', 'Reports SHA'],
  releaseVerified: ['驗證上線', 'Live and version checked'],
  diffUploaded: ['比較已上傳（腳本）', 'Comparison uploaded (script)'],
};

const HINT_DAYS = 30;
const hintKey = (project: string) => `flow-legacy-hint:${project}`;
const hintHidden = (project: string) => {
  const at = Number(localStorage.getItem(hintKey(project)) || 0);
  return at > 0 && Date.now() - at < HINT_DAYS * 86_400_000;
};

// 舊版流程的專案：提示可以轉。轉換＝每條流程換成新版步驟（步驟編號不變，進行中的卡照舊走完）＋打開新版開關；不動資料庫結構
function LegacyFlowHint({ project, workflow }: { project: string; workflow: ProjectWorkflowConfig }) {
  const queryClient = useQueryClient();
  const [hidden, setHidden] = useState(() => hintHidden(project));
  const [busy, setBusy] = useState(false);
  if (hidden) return null;

  async function convert() {
    const ok = await confirmDialog({
      title: L('轉成新版流程？', 'Convert to the new workflow?'),
      message: (
        <ul className="small">
          <li>
            {L(
              '開發 → 開發；提交 → 提交（要人同意照舊）',
              'Develop → Develop; Commit → Commit (approval stays)',
            )}
          </li>
          <li>
            {L(
              '審查、驗收 → 步驟的檢查項目；推主分支＋部署 → 結束之後接部屬流程',
              'Review and acceptance → step checks; push + deploy → a deploy flow after this one',
            )}
          </li>
          <li>
            {L(
              '進行中的卡照舊版走完，新開的卡走新版',
              'Cards in progress finish on the old flow; new cards use the new one',
            )}
          </li>
        </ul>
      ),
      confirmText: L('轉成新版', 'Convert'),
      cancelText: t('取消'),
    });
    if (!ok) return;
    setBusy(true);
    try {
      const base = `/api/projects/${encodeURIComponent(project)}`;
      const flows: WorkflowFlowConfig[] = [];
      for (const flow of workflow.flows) {
        if (flow.steps.some(s => s.version === 2)) {
          flows.push(flow);
          continue;
        }
        const copied = await api<{ flow: WorkflowFlowConfig }>(`${base}/workflow/copy-v2`, {
          method: 'POST',
          body: { flowId: flow.id },
        });
        flows.push({
          ...copied.flow,
          id: flow.id,
          name: flow.name,
          isDefault: flow.isDefault,
          cardTypes: flow.cardTypes,
          emergency: flow.emergency,
        });
      }
      const payload = { ...workflow, flows, baseRevision: workflow.revision } as Record<string, unknown>;
      for (const k of ['flowV2', 'textContext', 'canEditFlows', 'reviewCandidates']) delete payload[k];
      await api(`${base}/workflow`, { method: 'PUT', body: payload });
      await api(`${base}/flow-v2`, { method: 'PUT', body: { on: true } });
      await queryClient.invalidateQueries({ queryKey: ['workflow-config', project] });
      toast(L('已轉成新版流程', 'Converted to the new workflow'));
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flow-legacy-hint note warn" data-testid="flow-legacy-hint" role="note">
      <b>{L('這個專案還在用舊版流程', 'This project still uses the old workflow')}</b>
      <span className="muted small">
        {' '}
        {L(
          '舊版照常能編輯、能用；轉成新版後步驟可以掛條件、決策點和結束之後的流程。',
          'The old workflow keeps working. The new one adds step conditions, decisions and follow-up flows.',
        )}
      </span>
      <div className="row">
        <button
          type="button"
          className="btn small primary"
          data-flow-convert=""
          disabled={busy}
          onClick={() => void convert()}
        >
          {L('轉成新版…', 'Convert…')}
        </button>
        <button
          type="button"
          className="btn small"
          data-flow-hint-later=""
          onClick={() => {
            localStorage.setItem(hintKey(project), String(Date.now()));
            setHidden(true);
          }}
        >
          {L('先不要', 'Not now')}
        </button>
      </div>
    </div>
  );
}

export function WorkflowSettingsTab({
  project,
  projectName,
  canEdit,
}: {
  project: string;
  projectName: string;
  canEdit: boolean;
}) {
  const { data: workflow, isLoading, error } = useWorkflowConfig(project);
  const participants = useParticipants().data ?? [];
  const [searchParams, setSearchParams] = useSearchParams();
  const deepFlowId = searchParams.get('flow');
  const deepStepId = searchParams.get('step');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorTarget, setEditorTarget] = useState<{ flowId?: string | null; stepId?: string | null } | null>(
    null,
  );
  const [repoOpen, setRepoOpen] = useState(false);
  const [openNotes, setOpenNotes] = useState<Record<string, boolean>>({});
  const [expandedFlows, setExpandedFlows] = useState<Record<string, boolean>>({});

  if (isLoading) return <p className="muted">{t('載入中…')}</p>;
  if (error) return <p className="error">{(error as Error).message}</p>;
  if (!workflow) return null;

  const editable = canEdit || (workflow.canEditFlows?.length ?? 0) > 0;
  const openEditorFor = (flowId?: string | null, stepId?: string | null) => {
    setEditorTarget(flowId || stepId ? { flowId, stepId } : null);
    setEditorOpen(true);
  };
  const closeEditor = () => {
    setEditorOpen(false);
    setEditorTarget(null);
    if (deepFlowId || deepStepId) {
      const next = new URLSearchParams(searchParams);
      next.delete('flow');
      next.delete('step');
      setSearchParams(next, { replace: true });
    }
  };
  const isEditorOpen = editorOpen || (editable && !!(deepFlowId || deepStepId));
  const resolvedFlowId = editorTarget?.flowId ?? deepFlowId;
  const resolvedStepId = editorTarget?.stepId ?? deepStepId;
  const totalSteps = workflow.flows.reduce((sum, f) => sum + f.steps.length, 0);

  const ownerName = (o: FlowOwnerRef) => ownerLabel(o, participants);

  const ownersText = (step: WorkflowStepConfig) => {
    const list = step.assignees?.length ? step.assignees : [step.assignee];
    return list.map(ownerName).join(L('、', ' / '));
  };

  const isFlowOpen = (flow: WorkflowFlowConfig, index: number) =>
    flow.id in expandedFlows
      ? !!expandedFlows[flow.id]
      : !!(flow.isDefault || (workflow.flows.length === 1 && index === 0));

  return (
    <div className="settings-workflow stack" data-workflow-summary data-testid="workflow-settings-tab">
      {canEdit && !workflow.flowV2 && workflow.flows.length > 0 && (
        <LegacyFlowHint project={project} workflow={workflow} />
      )}
      <div className="wf-summary-bar">
        <div className="wf-summary-meta">
          <b>
            {L(
              `${workflow.flows.length} 套流程 · 共 ${totalSteps} 步`,
              `${workflow.flows.length} flows · ${totalSteps} steps`,
            )}
          </b>
          <span className="muted small" data-testid="workflow-advanced">
            {L('模式：', 'Mode: ')}
            {workflow.mode === 'configured'
              ? L('照設定的流程', 'Configured')
              : L('AI 自己判斷', 'AI decides')}
            {workflow.revision !== undefined ? ` · ${L('版本', 'Rev')} v${workflow.revision}` : ''}
          </span>
        </div>
        <div className="row">
          {editable && (
            <button
              type="button"
              className="btn primary"
              data-settings-edit-workflow=""
              data-testid="workflow-edit-btn"
              onClick={() => setEditorOpen(true)}
            >
              {L('編輯流程', 'Edit workflow')}
            </button>
          )}
          {editable && (
            <button
              type="button"
              className="btn"
              data-testid="workflow-repos-btn"
              onClick={() => setRepoOpen(true)}
            >
              {L('程式庫設定', 'Repositories')}
            </button>
          )}
        </div>
      </div>

      <ReviewSharedFold projectId={project} editable={editable} />
      {workflow.flows.length === 0 ? (
        <div className="empty-state" data-testid="workflow-empty">
          <p>
            {L(
              '流程決定一張卡從開始到結案要經過哪些步驟、由誰負責。',
              'A workflow sets the steps a card goes through from start to done, and who owns each one.',
            )}
          </p>
          {editable && (
            <button type="button" className="btn primary" onClick={() => setEditorOpen(true)}>
              {L('新增第一個流程', 'Add your first workflow')}
            </button>
          )}
        </div>
      ) : (
        workflow.flows.map((flow, flowIdx) => {
          const open = isFlowOpen(flow, flowIdx);
          const cardCount = flow.steps.filter(s => stepScopeOf(s) === 'card').length;
          const batchCount = flow.steps.filter(s => stepScopeOf(s) === 'batch').length;
          let seq = 0;
          return (
            <section key={flow.id} className="wf-flow-card" data-wf-flow={flow.id}>
              <div className="wf-flow-head">
                <button
                  type="button"
                  className="wf-flow-toggle"
                  aria-expanded={open}
                  onClick={() => setExpandedFlows(prev => ({ ...prev, [flow.id]: !open }))}
                >
                  <span aria-hidden="true">{open ? '▾' : '▸'}</span>
                  <b>{flow.name}</b>
                  {flow.isDefault && <span className="pill-tag blue">{L('預設', 'Default')}</span>}
                  <span className="muted small">
                    {open && cardCount && batchCount
                      ? L(
                          `每張卡 ${cardCount} 步 · 一批一起 ${batchCount} 步`,
                          `${cardCount} per card · ${batchCount} batch`,
                        )
                      : L(`${flow.steps.length} 步`, `${flow.steps.length} steps`)}
                  </span>
                </button>
                {editable && (
                  <button type="button" className="btn small" onClick={() => openEditorFor(flow.id)}>
                    {L('編輯', 'Edit')}
                  </button>
                )}
              </div>

              {!open ? (
                <div className="wf-flow-chain small muted">
                  {flow.steps.map((s, idx) => (
                    <span key={s.id}>
                      {idx > 0 && ' → '}
                      {idx + 1} {s.name}
                    </span>
                  ))}
                </div>
              ) : (
                <div className="wf-step-table">
                  <div className="wf-step-head small muted">
                    <span>{L('步驟', 'Step')}</span>
                    <span>{L('誰負責', 'Owner')}</span>
                    <span>{L('怎麼算完成', 'Done when')}</span>
                    <span>{L('檢查與同意', 'Checks & approval')}</span>
                  </div>
                  {(['card', 'batch'] as const).map(scope => {
                    const scoped = flow.steps.filter(s => stepScopeOf(s) === scope);
                    if (!scoped.length) return null;
                    const groups = groupParallelSteps(scoped);
                    return (
                      <div key={scope} className="wf-scope-group">
                        <div className="wf-sum-scope">
                          {scope === 'card'
                            ? L('每張卡', 'Per card')
                            : L('一批一起上線', 'Released together')}
                        </div>
                        <ul className="settings-workflow-steps wf-steps-list">
                          {groups.flatMap(peers =>
                            peers.map((step, idx) => {
                              seq += 1;
                              const isPar = peers.length > 1;
                              const done = step.completion && DONE_LABEL[step.completion];
                              const noteOpen = !!openNotes[step.id];
                              const isDecision = step.kind === 'decision' || !!step.decision;
                              const isAiCheck =
                                !!step.review ||
                                ['reviewPassed', 'acceptancePassed'].includes(step.completion ?? '');
                              return (
                                <li
                                  key={step.id}
                                  className={`wf-step-row${isPar ? ` par${idx === 0 ? ' par-first' : ''}` : ''}`}
                                  data-wf-sum-step={step.id}
                                >
                                  {isPar && idx === 0 && (
                                    <span className="wf-par-label">{L('同時進行', 'In parallel')}</span>
                                  )}
                                  <div className="wf-step-grid">
                                    <div className="wf-col-step">
                                      <span className="wf-step-num">{seq}</span>
                                      <div className="wf-step-title">
                                        <b>{step.name}</b>
                                        {step.notes && (
                                          <button
                                            type="button"
                                            className="wf-tag notes"
                                            aria-expanded={noteOpen}
                                            onClick={() =>
                                              setOpenNotes(prev => ({
                                                ...prev,
                                                [step.id]: !prev[step.id],
                                              }))
                                            }
                                          >
                                            {L('看說明', 'Notes')}
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                    <div className="wf-col-owner small">{ownersText(step)}</div>
                                    <div className="wf-col-done small">
                                      {isDecision
                                        ? L('選一個答案', 'Pick an option')
                                        : step.completion === 'written'
                                          ? `「${step.completionText ?? ''}」`
                                          : done
                                            ? L(done[0], done[1])
                                            : (step.completion ?? '')}
                                    </div>
                                    <div className="wf-col-tags">
                                      {step.approval?.required && (
                                        <span className="wf-tag approval">
                                          {L('要人同意', 'Needs approval')}
                                        </span>
                                      )}
                                      {isAiCheck && (
                                        <span className="wf-tag ai">{L('AI 檢查', 'AI check')}</span>
                                      )}
                                      {isDecision && (
                                        <span className="wf-tag decision">{L('決策點', 'Decision')}</span>
                                      )}
                                      {SYSTEM_ACTIONS.has(step.action) && (
                                        <span className="wf-tag sys">{L('系統步驟', 'System step')}</span>
                                      )}
                                      {!!step.hooks?.length && (
                                        <span className="wf-tag" data-wf-sum-bell={step.id}>
                                          🔔 {L(`通知 ${step.hooks.length}`, `Notify ${step.hooks.length}`)}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  {step.notes && noteOpen && (
                                    <div className="wf-sum-notes">
                                      <div className="muted small">
                                        {L(
                                          '步驟說明 · 人寫的說明，只當參考',
                                          'Step notes · for reference only',
                                        )}
                                      </div>
                                      <div>{step.notes}</div>
                                    </div>
                                  )}
                                </li>
                              );
                            }),
                          )}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })
      )}

      <details className="wf-review-placeholder" data-wf-review-shared="">
        <summary className="wf-review-summary">
          <b>{L('審查共用設定', 'Shared review settings')}</b>
          <span className="pill-tag">{L('預留位置', 'Reserved')}</span>
          <span className="muted small">
            {L(
              '預設收合，保留給審查共用設定整併使用。',
              'Collapsed by default; reserved for shared review settings.',
            )}
          </span>
        </summary>
      </details>

      {isEditorOpen && (
        <WorkflowEditorModal
          project={project}
          projectName={projectName}
          initialConfig={workflow}
          initialFlowId={resolvedFlowId}
          initialStepId={resolvedStepId}
          onClose={closeEditor}
        />
      )}

      {repoOpen && (
        <RepoEditorModal
          project={project}
          projectName={projectName}
          initialRepos={workflow.repositories ?? []}
          onClose={() => setRepoOpen(false)}
        />
      )}
    </div>
  );
}
