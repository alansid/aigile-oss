import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isShaDiffOnlyCheck,
  matchStepUpload,
  resolveStepSha,
  resolveStepTurn,
  stepApprovalMeta,
} from './flow-step-meta.ts';
import type { ChangeUpload, FlowCondition, FlowStep } from './types.ts';

test('resolveStepSha 與 matchStepUpload 精確對應相同版本的 changeUploads，不誤抓最新一版', () => {
  const sha1 = '6d0d62b4aabbccddeeff00112233445566778899';
  const sha2 = '98de8114aabbccddeeff00112233445566778899';
  const uploads: ChangeUpload[] = [
    { roundId: 'up_new', version: sha2, files: 2, added: 5, removed: 1, at: '2026-12-07T04:33:00Z' },
    { roundId: 'up_target', version: sha1, files: 12, added: 340, removed: 58, at: '2026-12-07T04:08:00Z' },
  ];
  const step: FlowStep = {
    stepId: 'commit',
    name: '提交',
    status: 'review',
    sha: sha1,
    conditions: [
      {
        id: 'c_check',
        type: 'check',
        state: 'passed',
        items: [
          { key: 'sha', label: '版本（SHA）', ref: 'sha' },
          { key: 'diff', label: '程式比較', ref: 'diff' },
        ],
        reported: [{ key: 'sha', ref: 'sha', value: sha1 }],
      },
    ],
  };

  const resolved = resolveStepSha(step, [step], uploads);
  assert.equal(resolved, sha1);
  const matched = matchStepUpload(step, resolved, uploads);
  assert.equal(matched?.roundId, 'up_target');
  assert.equal(matched?.files, 12);
  assert.equal(matched?.added, 340);
  assert.equal(matched?.removed, 58);
});

test('resolveStepSha 可從前置開發步驟沿用版本 SHA', () => {
  const sha = '4dda60e78aabf0943f4787f7b4a553e830bb3609';
  const dev: FlowStep = {
    stepId: 'dev',
    name: '開發（有畫面）',
    status: 'done',
    at: '2026-12-07T04:00:00Z',
    conditions: [
      {
        id: 'c_dev',
        type: 'check',
        state: 'passed',
        reported: [{ key: 'sha', ref: 'sha', value: sha }],
      },
    ],
  };
  const commit: FlowStep = {
    stepId: 'commit',
    name: '提交',
    status: 'review',
    dependsOn: ['dev'],
    conditions: [
      {
        id: 'c_check',
        type: 'check',
        state: 'passed',
        items: [
          { key: 'sha', ref: 'sha' },
          { key: 'diff', ref: 'diff' },
        ],
      },
    ],
  };

  assert.equal(resolveStepSha(commit, [dev, commit], []), sha);
});

test('stepApprovalMeta 區分等待誰同意與已同意紀錄，並忽略關閉的平台保護', () => {
  const step: FlowStep = {
    stepId: 'commit',
    name: '提交',
    status: 'review',
    conditions: [
      {
        id: 'c_approve',
        type: 'approve',
        state: 'waiting',
        canDecide: false,
        pending: [{ participantId: 'p1', name: '劉昱志' }],
      },
      {
        id: 'sys',
        type: 'protect',
        state: 'passed',
        approval: null,
      },
    ],
  };

  const waiting = stepApprovalMeta(step);
  assert.equal(waiting.isAwaitingApproval, true);
  assert.equal(waiting.canApproveNow, false);
  assert.equal(waiting.waitingNames, '劉昱志');
  assert.equal(waiting.approvedRecord, null);

  const doneStep: FlowStep = {
    stepId: 'commit',
    name: '提交',
    status: 'done',
    at: '2026-12-07T06:20:00Z',
    conditions: [
      {
        id: 'c_approve',
        type: 'approve',
        state: 'passed',
        by: [{ participantId: 'p1', name: '劉昱志', at: '2026-12-07T06:20:00Z' }],
      },
    ],
  };
  const doneMeta = stepApprovalMeta(doneStep);
  assert.equal(doneMeta.isAwaitingApproval, false);
  assert.equal(doneMeta.approvedRecord?.approverNames, '劉昱志');
  assert.equal(doneMeta.approvedRecord?.at, '2026-12-07T06:20:00Z');
});

test('isShaDiffOnlyCheck 只針對純 SHA/diff 的 check 條件回傳 true', () => {
  const shaDiff: FlowCondition = {
    id: 'c1',
    type: 'check',
    state: 'passed',
    items: [
      { key: 'sha', ref: 'sha' },
      { key: 'diff', ref: 'diff' },
    ],
  };
  const reqOnly: FlowCondition = {
    id: 'c2',
    type: 'check',
    state: 'passed',
    items: [{ key: 'req', ref: 'req' }],
  };
  assert.equal(isShaDiffOnlyCheck(shaDiff), true);
  assert.equal(isShaDiffOnlyCheck(reqOnly), false);
});

test('resolveStepTurn 區分輪到自己、負責人代操作、與 AI 處理中', () => {
  const participants = [
    { participantId: 'p_lead', name: 'PO', memberType: 'human' as const },
    { participantId: 'p_dev', name: 'Dev', memberType: 'human' as const },
    { participantId: 'p_ai', name: 'AI審碼', memberType: 'ai' as const },
  ];

  const myDecision: FlowStep = {
    stepId: 'decide',
    name: '決策點等你選',
    status: 'ready',
    decision: {
      open: true,
      canChoose: true,
      question: '選哪條路？',
      who: [{ participantId: 'p_lead', name: 'PO' }],
    },
  };
  const rMyDecision = resolveStepTurn(myDecision, 'p_lead', participants);
  assert.equal(rMyDecision.mine, true);
  assert.equal(rMyDecision.canProxy, false);
  assert.equal(rMyDecision.stripTone, 'mine');
  assert.equal(rMyDecision.kind, 'decision-mine');

  const proxyDecision: FlowStep = {
    stepId: 'decide',
    name: '決策點',
    status: 'ready',
    decision: {
      open: true,
      canChoose: true,
      question: '選哪條路？',
      who: [{ participantId: 'p_dev', name: 'Dev' }],
    },
  };
  const rProxyDecision = resolveStepTurn(proxyDecision, 'p_lead', participants);
  assert.equal(rProxyDecision.mine, false);
  assert.equal(rProxyDecision.canProxy, true);
  assert.equal(rProxyDecision.stripTone, 'others');
  assert.equal(rProxyDecision.kind, 'decision-other');
  assert.equal(rProxyDecision.who, 'Dev');

  const aiStep: FlowStep = {
    stepId: 'review',
    name: '審碼',
    status: 'review',
    canMark: true,
    doer: { participantId: 'p_ai', name: 'AI審碼', memberType: 'ai' },
  };
  const rAi = resolveStepTurn(aiStep, 'p_lead', participants);
  assert.equal(rAi.mine, false);
  assert.equal(rAi.aiWorking, true);
  assert.equal(rAi.stripTone, 'ai');
  assert.equal(rAi.kind, 'ai-working');
  assert.equal(rAi.who, 'AI審碼');

  const proxyManual: FlowStep = {
    stepId: 'dev',
    name: '開發',
    status: 'ready',
    canMark: true,
    doer: { participantId: 'p_dev', name: 'Dev', memberType: 'human' },
  };
  const rProxyManual = resolveStepTurn(proxyManual, 'p_lead', participants);
  assert.equal(rProxyManual.mine, false);
  assert.equal(rProxyManual.canProxy, true);
  assert.equal(rProxyManual.stripTone, 'others');
  assert.equal(rProxyManual.who, 'Dev');
});
