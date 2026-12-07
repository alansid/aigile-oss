import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildDiagramLayout,
  extractBackEdges,
  mergeAiProposalSteps,
  stepHasApprovalLock,
} from './flow-diagram.ts';
import type { WorkflowStepConfig } from './types.ts';

const baseStep = (id: string, name: string, dependsOn: string[] = []): WorkflowStepConfig => ({
  id,
  name,
  action: 'custom',
  version: 2,
  scope: 'card',
  dependsOn,
  assignee: { kind: 'role', id: 'PG' },
  approval: { required: false, count: 1, eligibleIds: [], allowAuthor: false },
});

test('buildDiagramLayout 排開決策點分支、平行步驟與彙整點', () => {
  const pick: WorkflowStepConfig = {
    ...baseStep('d1', '有畫面嗎？', []),
    kind: 'decision',
    decision: {
      who: [{ kind: 'role', id: 'PO' }],
      options: [
        { id: 'yes', label: '有畫面' },
        { id: 'no', label: '沒有畫面' },
      ],
    },
  };
  const ux: WorkflowStepConfig = {
    ...baseStep('ux', 'UX設計', ['d1']),
    via: { d1: ['yes'] },
  };
  const devUi: WorkflowStepConfig = {
    ...baseStep('dev_ui', '開發（有畫面）', ['ux']),
  };
  const devNoUi: WorkflowStepConfig = {
    ...baseStep('dev_no', '開發（無畫面）', ['d1']),
    via: { d1: ['no'] },
  };
  const commit: WorkflowStepConfig = {
    ...baseStep('commit', '提交', ['dev_ui', 'dev_no']),
    action: 'commit',
    approval: { required: true },
  };

  const layout = buildDiagramLayout([pick, ux, devUi, devNoUi, commit]);
  assert.ok(layout.root, '應產生有效樹狀圖');
  assert.equal(layout.root!.length, 2);
  assert.equal(layout.root![0]!.kind, 'decision');
  if (layout.root![0]!.kind === 'decision') {
    assert.equal(layout.root![0]!.opts[0]!.seq.length, 2);
    assert.equal(layout.root![0]!.opts[1]!.seq.length, 1);
  }
  assert.equal(layout.root![1]!.kind, 'step');
  assert.equal(stepHasApprovalLock(commit), true);
});

test('extractBackEdges 解析「不同意就退回」的前置步驟', () => {
  const dev = baseStep('dev', '開發', []);
  const qa: WorkflowStepConfig = {
    ...baseStep('qa', '測試', ['dev']),
    text: { v: 1, lines: [{ id: 'l1', text: '不同意就退回 開發，最多 2 次' }] },
  };
  const back = extractBackEdges([dev, qa]);
  assert.equal(back.length, 1);
  assert.deepEqual({ fromId: back[0]!.fromId, toId: back[0]!.toId }, { fromId: 'qa', toId: 'dev' });
});

test('mergeAiProposalSteps 在 append 模式下把新步驟接在目前尾端步驟之後', () => {
  const existing = [baseStep('s1', '需求', []), baseStep('s2', '開發', ['s1'])];
  const proposal = [baseStep('p1', '審查', []), baseStep('p2', '發布', ['p1'])];
  const merged = mergeAiProposalSteps(proposal, 'append', existing);
  assert.equal(merged.length, 4);
  assert.deepEqual(merged[2]!.dependsOn, ['s2']);
  assert.deepEqual(merged[3]!.dependsOn, ['p1']);
});
