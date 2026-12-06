// 流程設定純函式：步驟分組（每張卡／一批一起上線）、平行步驟、草稿檢查
import type { WorkflowFlowConfig, WorkflowStepConfig } from './types.ts';

export const SYSTEM_ACTIONS = new Set(['develop', 'commit', 'pushBranch', 'pushMain', 'migrate', 'deploy']);
export const BATCH_ACTIONS = new Set(['integrate', 'pushMain', 'migrate', 'deploy']);

export function stepScopeOf(step: Pick<WorkflowStepConfig, 'action' | 'scope'>): 'card' | 'batch' {
  if (step.action === 'custom') return step.scope === 'batch' ? 'batch' : 'card';
  return BATCH_ACTIONS.has(step.action) ? 'batch' : 'card';
}

/** 同一個 scope 內，前置依賴完全相同的步驟歸為平行一組 */
export function groupParallelSteps(steps: WorkflowStepConfig[]): WorkflowStepConfig[][] {
  const depKey = (s: WorkflowStepConfig) => JSON.stringify([...(s.dependsOn ?? [])].sort());
  const seen = new Set<string>();
  const groups: WorkflowStepConfig[][] = [];
  for (const step of steps) {
    if (seen.has(step.id)) continue;
    const peers = step.dependsOn?.length
      ? steps.filter(s => !seen.has(s.id) && depKey(s) === depKey(step))
      : [step];
    for (const p of peers) seen.add(p.id);
    groups.push(peers);
  }
  return groups;
}

export function validateFlowsDraft(flows: WorkflowFlowConfig[]): string | null {
  for (const flow of flows) {
    if (!flow.name.trim()) return '流程名稱不能空白';
    const stepIds = new Set(flow.steps.map(s => s.id));
    for (const step of flow.steps) {
      if (!step.name.trim()) return `流程「${flow.name}」有步驟名稱空白`;
      if (step.dependsOn.includes(step.id)) return `步驟「${step.name}」不能依賴自己`;
      for (const dep of step.dependsOn) {
        if (!stepIds.has(dep)) return `步驟「${step.name}」的前置步驟不存在`;
      }
    }
  }
  return null;
}
