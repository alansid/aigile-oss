// 流程編輯器「地圖」分頁：依每張卡／一批一起上線與平行步驟繪製流程圖，支援拖曳步驟到另一步上設為「同時進行」
import { useState } from 'react';
import { L } from '../../../shared/i18n';
import { groupParallelSteps, stepScopeOf } from '../logic';
import type { WorkflowStepConfig } from '../types';

export function WorkflowMapView({
  steps,
  selectedStepId,
  onSelectStep,
  onMakeParallel,
}: {
  steps: WorkflowStepConfig[];
  selectedStepId: string | null;
  onSelectStep: (stepId: string) => void;
  onMakeParallel: (draggedId: string, targetId: string) => void;
}) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  if (!steps.length) {
    return (
      <p className="muted small">
        {L('尚無步驟，請點「＋ 步驟」開始。', 'No steps yet. Add a step to start.')}
      </p>
    );
  }

  return (
    <div className="wf-map stack" data-testid="workflow-map-view">
      <p className="muted small">
        {L(
          '點步驟開右側編輯；把一步拖到另一步上放開，會改成相同前置（同時進行）。',
          'Click a step to edit; drag one step onto another to run them in parallel.',
        )}
      </p>
      {(['card', 'batch'] as const).map(scope => {
        const scoped = steps.filter(s => stepScopeOf(s) === scope);
        if (!scoped.length) return null;
        const cols = groupParallelSteps(scoped);
        return (
          <div key={scope} className="stack">
            <h5 className="wf-sum-scope">
              {scope === 'card' ? L('每張卡', 'Per card') : L('一批一起上線', 'Released together')}
            </h5>
            <div className="wf-map-cols row" style={{ alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
              {cols.map((col, colIdx) => (
                <div key={colIdx} className="wf-map-col stack" style={{ minWidth: 150 }}>
                  {col.length > 1 && <span className="wf-par-label">{L('同時進行', 'In parallel')}</span>}
                  {col.map(step => {
                    const selected = step.id === selectedStepId;
                    const isOver = overId === step.id && draggingId !== step.id;
                    return (
                      <button
                        key={step.id}
                        type="button"
                        draggable
                        className={`btn small wf-map-node${selected ? ' primary' : ''}${isOver ? ' drop-over' : ''}`}
                        data-testid={`wf-map-node-${step.id}`}
                        onClick={() => onSelectStep(step.id)}
                        onDragStart={() => setDraggingId(step.id)}
                        onDragEnd={() => {
                          setDraggingId(null);
                          setOverId(null);
                        }}
                        onDragOver={e => {
                          e.preventDefault();
                          if (draggingId && draggingId !== step.id) setOverId(step.id);
                        }}
                        onDragLeave={() => {
                          if (overId === step.id) setOverId(null);
                        }}
                        onDrop={e => {
                          e.preventDefault();
                          if (draggingId && draggingId !== step.id) {
                            onMakeParallel(draggingId, step.id);
                          }
                          setDraggingId(null);
                          setOverId(null);
                        }}
                      >
                        <div>
                          <b>{step.name}</b>
                          {step.kind === 'decision' && (
                            <span className="pill-tag grey"> {L('決策點', 'Decision')}</span>
                          )}
                        </div>
                        <div className="muted small">
                          {step.assignee.id || L('未指定', 'Unassigned')}
                          {step.review ? ` · ${L('要審查', 'Review')}` : ''}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
