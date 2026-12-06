// 專案設定「流程」分頁：顯示模式、流程清單與步驟摘要（每張卡／一批一起上線、平行步驟、展開步驟說明）、開編輯器與程式庫設定
import { useState } from 'react';
import { useParticipants } from '../../../shared/api/queries';
import { L, t } from '../../../shared/i18n';
import { SYSTEM_ACTIONS, groupParallelSteps, stepScopeOf } from '../logic';
import { useWorkflowConfig } from '../queries';
import type { WorkflowStepConfig } from '../types';
import { RepoEditorModal } from './repo-editor-modal';
import { WorkflowEditorModal } from './workflow-editor-modal';

const DONE_LABEL: Record<string, [string, string]> = {
  manual: ['手動標完成', 'Marked done'],
  reviewPassed: ['審查通過', 'Review passed'],
  acceptancePassed: ['驗收通過', 'Check passed'],
  testsPassed: ['測試通過', 'All tests pass'],
  shaReported: ['回報 SHA', 'Reports SHA'],
  releaseVerified: ['驗證上線', 'Live and version checked'],
  diffUploaded: ['比較已上傳（腳本）', 'Comparison uploaded (script)'],
};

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
  const [editorOpen, setEditorOpen] = useState(false);
  const [repoOpen, setRepoOpen] = useState(false);
  const [openNotes, setOpenNotes] = useState<Record<string, boolean>>({});

  if (isLoading) return <p className="muted">{t('載入中…')}</p>;
  if (error) return <p className="error">{(error as Error).message}</p>;
  if (!workflow) return null;

  const editable = canEdit || (workflow.canEditFlows?.length ?? 0) > 0;

  const ownerName = (o: { kind: string; id?: string }) =>
    o.kind === 'role'
      ? `${L('角色 ', 'role ')}${o.id ?? ''}`
      : (participants.find(p => p.participantId === o.id)?.name ?? o.id ?? '');

  const ownersText = (step: WorkflowStepConfig) => {
    const list = step.assignees?.length ? step.assignees : [step.assignee];
    return `${L('負責：', 'Owner: ')}${list.map(ownerName).join(L('、', ' or '))}`;
  };

  return (
    <div className="settings-workflow stack" data-workflow-summary data-testid="workflow-settings-tab">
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

      <dl className="dfields compact">
        <dt>{L('模式', 'Mode')}</dt>
        <dd>
          {workflow.mode === 'configured'
            ? L('照下面設定的流程', 'Follow the flow below')
            : L('AI 自己判斷', 'Let AI decide')}
        </dd>
        {workflow.revision !== undefined && (
          <>
            <dt>{L('版本', 'Revision')}</dt>
            <dd>v{workflow.revision}</dd>
          </>
        )}
      </dl>

      <h3>{L('流程與步驟', 'Flows and steps')}</h3>
      {workflow.flows.length === 0 ? (
        <p className="muted">{L('尚無流程', 'No flows yet')}</p>
      ) : (
        workflow.flows.map(flow => {
          let seq = 0;
          return (
            <section key={flow.id} className="wf-flow-card">
              <h4>
                {flow.name} {flow.isDefault && <span className="pill-tag blue">{L('預設', 'Default')}</span>}
              </h4>
              {(['card', 'batch'] as const).map(scope => {
                const scoped = flow.steps.filter(s => stepScopeOf(s) === scope);
                if (!scoped.length) return null;
                const groups = groupParallelSteps(scoped);
                return (
                  <div key={scope}>
                    <h5 className="wf-sum-scope">
                      {scope === 'card' ? L('每張卡', 'Per card') : L('一批一起上線', 'Released together')}
                    </h5>
                    <ol className="settings-workflow-steps">
                      {groups.flatMap(peers =>
                        peers.map((step, idx) => {
                          seq += 1;
                          const isPar = peers.length > 1;
                          const done = step.completion && DONE_LABEL[step.completion];
                          const noteOpen = !!openNotes[step.id];
                          return (
                            <li
                              key={step.id}
                              className={isPar ? `par${idx === 0 ? ' par-first' : ''}` : ''}
                              data-wf-sum-step={step.id}
                            >
                              {isPar && idx === 0 && (
                                <span className="wf-par-label">{L('同時進行', 'In parallel')}</span>
                              )}
                              <div className="wf-sum-name">
                                <b>
                                  {seq} · {step.name}
                                </b>
                                {step.notes && (
                                  <button
                                    type="button"
                                    className="wf-tag notes"
                                    aria-expanded={noteOpen}
                                    onClick={() =>
                                      setOpenNotes(prev => ({ ...prev, [step.id]: !prev[step.id] }))
                                    }
                                  >
                                    📝 {L('看說明', 'Show notes')}
                                  </button>
                                )}
                              </div>
                              <div className="wf-sum-line">
                                <span>
                                  {step.completion === 'written'
                                    ? `「${step.completionText ?? ''}」`
                                    : done
                                      ? L(done[0], done[1])
                                      : (step.completion ?? '')}
                                </span>
                                {SYSTEM_ACTIONS.has(step.action) && (
                                  <span className="wf-tag sys">{L('系統步驟', 'System step')}</span>
                                )}
                                {step.approval?.required && (
                                  <span className="wf-tag approval">{L('要人同意', 'Needs approval')}</span>
                                )}
                              </div>
                              <div className="wf-sum-line muted">{ownersText(step)}</div>
                              {step.notes && noteOpen && (
                                <div className="wf-sum-notes">
                                  <div className="muted small">
                                    {L('步驟說明 · 人寫的說明，只當參考', 'Step notes · for reference only')}
                                  </div>
                                  <div>{step.notes}</div>
                                </div>
                              )}
                            </li>
                          );
                        }),
                      )}
                    </ol>
                  </div>
                );
              })}
            </section>
          );
        })
      )}

      {editorOpen && (
        <WorkflowEditorModal
          project={project}
          projectName={projectName}
          initialConfig={workflow}
          onClose={() => setEditorOpen(false)}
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
