// 1. 舊版流程卡卡在提交、專案已設 commit 不用問時，同一步上的 approve 條件應一併免除，不再擋在「流程等你」
// 2. 四種卡（開發流程卡、部屬流程卡、有子卡的母卡、子卡）與舊版流程卡直接結案（done/dropped）皆不回 500
import assert from 'node:assert/strict';
import { startKit } from './browser-kit.js';

const kit = await startKit('flow-close-waiver');
try {
  const ok = (r, m = '') => {
    assert.ok(r.status < 300, m + ' ' + r.status + JSON.stringify(r.body));
    return r.body;
  };
  const lead = ok(await kit.call(null, '/api/join', 'POST', { name: '昱志', role: 'PO' }));
  const devJ = ok(await kit.call(null, '/api/join', 'POST', { name: '小陳', role: 'PG' }));
  const pj = ok(await kit.call(lead.token, '/api/projects')).items[0].id;
  const P = encodeURIComponent(pj);
  const wf = `/api/projects/${P}/workflow`;

  ok(await kit.call(lead.token, `/api/participants/${devJ.participant.participantId}/projects`, 'PUT', { projects: [pj] }));
  ok(await kit.call(lead.token, `/api/projects/${P}/flow-v2`, 'PUT', { on: true }));

  const base = {
    scope: 'card',
    version: 2,
    completion: 'manual',
    skipWhen: 'never',
    approval: { required: false, count: 1, allowAuthor: true, eligibleIds: [] },
  };
  // v1：開發流程「提交」帶有明確 approve 條件
  ok(await kit.call(lead.token, wf, 'PUT', {
    mode: 'configured',
    confirmProjectName: pj,
    baseRevision: ok(await kit.call(lead.token, wf)).revision,
    repositories: [],
    flows: [
      {
        id: 'dev',
        name: '開發流程',
        isDefault: true,
        cardTypes: [],
        emergency: false,
        steps: [
          {
            ...base,
            id: 'commit',
            name: '提交',
            action: 'commit',
            dependsOn: [],
            assignee: { kind: 'role', id: 'PG' },
            conditions: { pass: [{ id: 'a11_2', type: 'approve', who: [{ kind: 'person', id: lead.participant.participantId }] }] },
          },
        ],
      },
      {
        id: 'dep',
        name: '部屬流程',
        isDefault: false,
        cardTypes: [],
        emergency: false,
        steps: [
          {
            ...base,
            id: 'deploy',
            name: '部署',
            action: 'deploy',
            dependsOn: [],
            assignee: { kind: 'person', id: lead.participant.participantId },
          },
        ],
      },
    ],
  }));

  // 鎖住舊版 v1 的卡
  const oldCard = ok(await kit.call(devJ.token, '/api/cards', 'POST', {
    project: pj,
    type: '工作',
    title: '舊版流程卡',
    requestId: 'old-v1',
    ownerId: devJ.participant.participantId,
    status: '進行中',
  })).cardId;
  ok(await kit.call(devJ.token, `/api/cards/${oldCard}`));
  const oldClose = ok(await kit.call(lead.token, '/api/cards', 'POST', {
    project: pj,
    type: '工作',
    title: '舊版流程直接結案卡',
    requestId: 'old-v1-close',
    ownerId: devJ.participant.participantId,
    status: '進行中',
  })).cardId;

  // 專案升級成 v2 並把 commit 設成不用先問（notify）
  ok(await kit.call(lead.token, wf, 'PUT', {
    mode: 'configured',
    confirmProjectName: pj,
    baseRevision: ok(await kit.call(lead.token, wf)).revision,
    repositories: [],
    flows: [
      {
        id: 'dev',
        name: '開發流程',
        isDefault: true,
        cardTypes: [],
        emergency: false,
        steps: [
          { ...base, id: 'commit', name: '提交', action: 'commit', dependsOn: [], assignee: { kind: 'role', id: 'PG' }, conditions: { pass: [] } },
        ],
      },
      {
        id: 'dep',
        name: '部屬流程',
        isDefault: false,
        cardTypes: [],
        emergency: false,
        steps: [
          { ...base, id: 'deploy', name: '部署', action: 'deploy', dependsOn: [], assignee: { kind: 'person', id: lead.participant.participantId } },
        ],
      },
    ],
  }));
  const ar = ok(await kit.call(lead.token, `/api/projects/${P}/approval-rules`));
  ok(await kit.call(lead.token, `/api/projects/${P}/approval-rules`, 'PUT', {
    revision: ar.revision,
    rules: ar.rules.map(rule => ({ ...rule, method: ['commit', 'localCommit'].includes(rule.id) ? 'notify' : rule.method })),
    custom: ar.custom,
    confirmProjectName: pj,
  }));

  // 舊卡標完成提交：應直接過關、不再等昱志點 a11_2，也不列入「流程等你」
  ok(await kit.call(devJ.token, `/api/cards/${oldCard}/steps`, 'POST', { stepId: 'commit', status: 'done' }));
  const afterMark = ok(await kit.call(lead.token, `/api/cards/${oldCard}`));
  assert.equal(afterMark.flow.kind, 'done', '舊版流程的 commit 應照專案不用先問規則直接過關');
  const oldCond = (afterMark.workflow?.steps || []).find(s => s.stepId === 'commit')?.conditions?.find(c => c.id === 'a11_2');
  assert.equal(oldCond?.state, 'passed', '舊版流程明確 approve 條件應隨專案不用先問一併放行');
  assert.equal(oldCond?.waived, true);
  assert.equal(oldCond?.canDecide, false);
  ok(await kit.call(lead.token, `/api/cards/${oldClose}/flow-jump`, 'POST', { stepId: '__close__', result: 'done', reason: '舊版流程直接結案' }));
  assert.equal(ok(await kit.call(lead.token, `/api/cards/${oldClose}`)).status, '已完成');

  // 直接結案四種卡（開發流程卡、有子卡的母卡、子卡、部屬流程卡）+ 舊版流程卡（未標完成直接結案）
  const rev2 = ok(await kit.call(lead.token, wf)).revision;
  const mk = async (title, extra = {}) =>
    ok(await kit.call(lead.token, '/api/cards', 'POST', {
      project: pj,
      type: '工作',
      title,
      requestId: `req-${Math.random()}`,
      ownerId: devJ.participant.participantId,
      status: '進行中',
      ...extra,
    })).cardId;

  const devCard = await mk('開發流程直接結案');
  const parentCard = await mk('母卡直接結案');
  const childCard = await mk('子卡隨母卡結案', { parent: parentCard });
  const childSolo = await mk('獨立子卡先結案', { parent: parentCard });
  const depCard = await mk('部屬流程直接結案');
  ok(await kit.call(lead.token, `/api/cards/${depCard}/flow-version`, 'POST', { revision: rev2, flowId: 'dep' }));

  ok(await kit.call(lead.token, `/api/cards/${devCard}/flow-jump`, 'POST', { stepId: '__close__', result: 'done', reason: '已上線' }));
  ok(await kit.call(lead.token, `/api/cards/${childSolo}/flow-jump`, 'POST', { stepId: '__close__', result: 'dropped', reason: '不做了' }));
  ok(await kit.call(lead.token, `/api/cards/${parentCard}/flow-jump`, 'POST', { stepId: '__close__', result: 'done', reason: '整批已上線', closeChildren: [childCard], detachUnchecked: true }));
  ok(await kit.call(lead.token, `/api/cards/${depCard}/flow-jump`, 'POST', { stepId: '__close__', result: 'done', reason: '已上線' }));

  assert.equal(ok(await kit.call(lead.token, `/api/cards/${childCard}`)).status, '已完成', '勾選的子卡應隨母卡完成');
  const droppedCard = ok(await kit.call(lead.token, `/api/cards/${childSolo}`));
  assert.equal(droppedCard.status, '已完成', 'result=dropped 應為已完成');
  assert.equal(droppedCard.workflow?.flowV2?.closedByHand?.result, 'dropped');
  console.log('flow-close-waiver-test：全部通過');
} finally {
  await kit.stop();
}
