import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupParallelSteps, stepScopeOf, validateFlowsDraft } from './logic.ts';
import type { WorkflowStepConfig } from './types.ts';

const baseStep = (
  overrides: Partial<WorkflowStepConfig> & { id: string; name: string },
): WorkflowStepConfig => ({
  action: 'custom',
  dependsOn: [],
  assignee: { kind: 'role', id: 'PG' },
  ...overrides,
});

test('stepScopeOf 與 groupParallelSteps 正確分組每張卡／批次與平行步驟', () => {
  assert.equal(stepScopeOf({ action: 'deploy' }), 'batch');
  assert.equal(stepScopeOf({ action: 'develop' }), 'card');
  assert.equal(stepScopeOf({ action: 'custom', scope: 'batch' }), 'batch');

  const steps = [
    baseStep({ id: 'a', name: '開發' }),
    baseStep({ id: 'b', name: '審查', dependsOn: ['a'] }),
    baseStep({ id: 'c', name: '安全檢查', dependsOn: ['a'] }),
    baseStep({ id: 'd', name: '結案', dependsOn: ['b', 'c'] }),
  ];
  const groups = groupParallelSteps(steps);
  assert.equal(groups.length, 3);
  assert.deepEqual(
    groups[1].map(s => s.id),
    ['b', 'c'],
  );
});

test('validateFlowsDraft 檢查空名稱、自依賴與無效前置步驟', () => {
  assert.equal(
    validateFlowsDraft([
      {
        id: 'f1',
        name: '開發流程',
        cardTypes: ['工作'],
        steps: [
          baseStep({ id: 's1', name: '開發' }),
          baseStep({ id: 's2', name: '審查', dependsOn: ['s1'] }),
        ],
      },
    ]),
    null,
  );
  assert.notEqual(
    validateFlowsDraft([
      {
        id: 'f1',
        name: '開發流程',
        cardTypes: ['工作'],
        steps: [baseStep({ id: 's1', name: '開發', dependsOn: ['s1'] })],
      },
    ]),
    null,
  );
});
