// 提交只同意一次，不分先後（PLAT-592 C）：卡上按同意、訊息上按「同意 commit：版本」、做的人先標完成或先交版本，任何順序都只算一次、不會互等卡住
// 用法：node scripts/message-card-approve-test.js
import assert from 'node:assert/strict';
import { startKit } from './browser-kit.js';

const A = 'a1'.repeat(20);
const kit = await startKit('msg-card-approve');
try {
  const { call } = kit;
  const liu = (await call(null, '/api/join', 'POST', { name: '王小明', role: 'PO' })).body, L = liu.participant.participantId;
  const pj = (await call(liu.token, '/api/projects')).body.items[0].id, P = encodeURIComponent(pj);
  const ai = (await call(liu.token, '/api/my-ais', 'POST', { projects: [pj], roleKey: 'PG', role: '程式開發', name: '示範PG', duties: 'd', style: 's', autonomy: 'a', mustConfirm: 'm', handoff: 'h' })).body;
  const ok = (r, msg) => { assert.ok(r.status < 300, `${msg || ''} ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
  const base = { skipWhen: 'never', approval: { required: false, count: 1, allowAuthor: true, eligibleIds: [] }, scope: 'card', completion: 'manual', when: 'always', version: 2, assignee: { kind: 'person', id: ai.participantId } };
  const S = (id, action, dependsOn, req, pass = []) => ({ ...base, id, name: id, action, dependsOn, conditions: { before: [], pass }, approval: { ...base.approval, required: !!req } });
  const steps = [S('dev', 'develop', []), S('commit', 'commit', ['dev'], true), S('qa', 'custom', ['commit'], false, [{ id: 'ok', type: 'approve', who: [{ kind: 'person', id: L }], back: { to: 'dev', max: 3 } }]), S('push', 'pushMain', ['qa'], true), S('dep', 'deploy', ['push'], true)];
  ok(await call(liu.token, `/api/projects/${P}/workflow`, 'PUT', { mode: 'configured', baseRevision: (await call(liu.token, `/api/projects/${P}/workflow`)).body.revision, repositories: [], flows: [{ id: 'main', name: '交付', cardTypes: [], isDefault: true, emergency: false, steps }] }), '存流程');
  ok(await call(liu.token, `/api/projects/${P}/flow-v2`, 'PUT', { on: true }));
  let n = 0;
  const card = async () => ok(await call(ai.token, '/api/cards', 'POST', { project: pj, title: '卡 ' + (++n), requestId: 'c' + n, ownerId: ai.participantId, status: '進行中' })).cardId;
  const ask = async (c, text) => ok(await call(ai.token, '/api/messages', 'POST', { project: pj, text, recipientIds: [L], replyFrom: [L], requestId: 'm' + (++n), cardId: c }));
  const reply = async (m, text) => ok(await call(liu.token, '/api/messages', 'POST', { project: pj, text: '[回覆] ' + text, replyToMessageId: m.messageId, requestId: 'r' + (++n) }));
  const mark = (c, stepId, extra = {}) => call(ai.token, `/api/cards/${c}/steps`, 'POST', { stepId, status: 'done', ...extra });
  const st = async (c, id) => (await call(liu.token, `/api/cards/${c}`)).body.workflow.steps.find(s => s.stepId === id);
  const sys = async (c, id = 'commit') => (await st(c, id)).conditions.find(x => x.type === 'protect');
  const line = v => `[需確認] 做好了\n請同意 commit：${v}`;

  const protect = (c, choice = 'approve') => call(liu.token, `/api/cards/${c}/steps/commit/protect`, 'POST', { choice });
  const report = (c, sha) => call(ai.token, `/api/cards/${c}/steps/commit/report`, 'POST', { conditionId: 'sys', items: [{ key: 'sha', value: sha }] });

  // 順序一：卡上先按（沒版本：409 並說明）→ 做的人交版本 → 卡上再按 → 標完成：一次同意就過
  const c1 = await card();
  ok(await mark(c1, 'dev'));
  let r = await protect(c1);
  assert.equal(r.status, 409); assert.equal(r.body.error.code, 'SHA_REQUIRED');
  ok(await report(c1, A));
  ok(await protect(c1));
  ok(await mark(c1, 'commit', { sha: A }));
  assert.equal((await st(c1, 'commit')).status, 'done', '同意一次，提交就過');

  // 順序二：做的人先標完成 → 差同意（409 說還差誰）→ 在訊息上按「同意 commit：版本」→ 同意算了、不用再到卡上按
  const c2 = await card();
  ok(await mark(c2, 'dev'));
  r = await mark(c2, 'commit', { sha: A });
  assert.equal(r.status, 409); assert.equal(r.body.error.code, 'APPROVAL_REQUIRED');
  const rep = await reply(await ask(c2, line(A)), `同意 commit：${A}`);
  assert.equal(rep.flowNote.recorded[0].stepId, 'commit', '回覆當場說先記下來了');
  assert.equal((await sys(c2)).approval.done, true);
  ok(await mark(c2, 'commit', { sha: A }));
  assert.equal((await st(c2, 'commit')).status, 'done', '訊息同意之後做的人再標完成就過');

  // 順序三：卡上先同意，訊息上又按一次 → 不重複計、不出錯
  const c3 = await card();
  ok(await mark(c3, 'dev'));
  ok(await report(c3, A));
  ok(await protect(c3));
  await reply(await ask(c3, line(A)), `同意 commit：${A}`);
  assert.equal((await sys(c3)).approval.by.length, 1, '同一個人只算一票');
  ok(await mark(c3, 'commit', { sha: A }));
  assert.equal((await st(c3, 'commit')).status, 'done');
  console.log('message-card-approve-test：全部通過');
} finally {
  await kit.stop();
}
