// 跳到決策點沒選到的分支：要真的跳過去並記成改選，不能寫了「已跳」流程又彈回原來那條
import assert from 'node:assert/strict';
import { startKit } from './browser-kit.js';

const kit = await startKit('flow-jump-branch');
try {
  const ok = (r, m = '') => { assert.ok(r.status < 300, m + ' ' + r.status + JSON.stringify(r.body)); return r.body; };
  const joined = ok(await kit.call(null, '/api/join', 'POST', { name: '昱志', role: 'PO' }));
  const lead = { token: joined.token, id: joined.participant.participantId };
  const pj = ok(await kit.call(lead.token, '/api/projects')).items[0].id, P = encodeURIComponent(pj), wf = `/api/projects/${P}/workflow`;
  const base = { action: 'custom', scope: 'card', version: 2, skipWhen: 'never', assignee: { kind: 'person', id: lead.id }, approval: { required: false, count: 1, allowAuthor: false, eligibleIds: [] } };
  const step = (id, name, dependsOn, extra = {}) => ({ ...base, id, name, dependsOn, ...extra });
  const steps = [
    step('p', 'PO確認', []),
    step('d', '要不要設計', ['p'], { kind: 'decision', decision: { options: [{ id: 'design', label: '需要設計' }, { id: 'plain', label: '不用設計' }], who: [{ kind: 'person', id: lead.id }] } }),
    step('ux', 'UX設計', ['d'], { via: { d: ['design'] } }),
    step('check', '設計確認', ['ux']),
    step('dev', '開發（無畫面）', ['d'], { via: { d: ['plain'] } }),
    step('end', '收尾', ['check', 'dev'])
  ];
  ok(await kit.call(lead.token, `/api/projects/${P}/flow-v2`, 'PUT', { on: true }));
  ok(await kit.call(lead.token, wf, 'PUT', { mode: 'configured', baseRevision: ok(await kit.call(lead.token, wf)).revision, repositories: [],
    flows: [{ id: 'branch', name: '分支流程', cardTypes: [], isDefault: true, emergency: false, steps }] }));
  const id = ok(await kit.call(lead.token, '/api/cards', 'POST', { project: pj, type: '工作', title: '跳分支', requestId: 'jump-branch', ownerId: lead.id, status: '進行中' })).cardId;
  const read = async () => {
    const w = ok(await kit.call(lead.token, '/api/cards/' + id)).workflow;
    return { jumpSteps: w.flowV2.jumpSteps, status: Object.fromEntries(w.steps.map(s => [s.stepId, s.status])), chosen: w.steps.find(s => s.stepId === 'd').decision.chosen?.optionId };
  };
  await read();
  ok(await kit.call(lead.token, `/api/cards/${id}/steps`, 'POST', { stepId: 'p', status: 'done' }));
  ok(await kit.call(lead.token, `/api/cards/${id}/steps/d/choose`, 'POST', { optionId: 'design' }));
  const before = await read();
  assert.equal(before.status.ux, 'ready');
  assert.equal(before.jumpSteps.find(s => s.id === 'dev').otherBranch, true);
  assert.equal(before.jumpSteps.find(s => s.id === 'check').otherBranch, undefined);

  const jump = async stepId => ok(await kit.call(lead.token, `/api/cards/${id}/flow-jump`, 'POST', { stepId, reason: '改走另一條' }), stepId);
  await jump('dev');
  const detail = ok(await kit.call(lead.token, '/api/cards/' + id));
  assert.ok(detail.log.some(entry => entry.text.includes('改選不用設計')), 'cross-branch choice is logged');

  let now = await read();
  assert.deepEqual([now.chosen, now.status.dev, now.status.ux, now.status.check], ['plain', 'ready', 'notRun', 'notRun']);

  // 再跳回另一條分支的第二步：前一步標略過，停在指定的那一步
  await jump('check');
  now = await read();
  assert.deepEqual([now.chosen, now.status.ux, now.status.check, now.status.dev], ['design', 'skipped', 'ready', 'notRun']);
  console.log('flow-jump-branch-test：跳到另一條分支會改選決策點並停在指定步驟');
} finally {
  await kit.stop();
}
