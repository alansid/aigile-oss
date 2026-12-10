// 同專案不可同名、不同專案可同名；同名時 @名字要消歧（API）。畫面上的同名提示在 web/e2e/composer-hints.spec.ts
import assert from 'node:assert';
import { startKit } from './browser-kit.js';

const kit = await startKit('dupname');
try {
  const { call, aiToken } = kit;
  const join = async (name, role = 'PG') => (await call(null, '/api/join', 'POST', { name, role })).body;
  const boss = await join('劉昱志', 'PO');
  const ming = await join('王小明', 'PG');
  assert.equal((await call(boss.token, `/api/participants/${ming.participant.participantId}/projects`, 'PUT', { projects: ['第二專案'] })).status, 200);

  // 1. 不同專案可同名、同專案擋下
  const inv1 = await call(boss.token, '/api/invites', 'POST', { name: '小華', role: 'UX', projects: ['預設專案'] });
  assert.equal(inv1.status, 201, JSON.stringify(inv1.body));
  assert.equal((await call(boss.token, '/api/invites', 'POST', { name: '小華', role: 'PG', projects: ['預設專案'] })).body.error.code, 'INVITE_EXISTS');
  const inv2 = await call(boss.token, '/api/invites', 'POST', { name: '小華', role: 'PG', projects: ['第二專案'] });
  assert.equal(inv2.status, 201, JSON.stringify(inv2.body));

  const j1 = (await call(null, '/api/auth/invite', 'POST', { token: inv1.body.url.split('/invite/')[1], name: '小華' })).body;
  const huaA = j1.participant;
  assert.equal((await call(boss.token, '/api/invites', 'POST', { name: '小華', role: 'PG', projects: ['預設專案'] })).body.error.code, 'NAME_TAKEN');
  const huaAi = await call(ming.token, '/api/my-ais', 'POST', {
    projects: ['第二專案'], roleKey: 'PG', role: '程式開發', name: '小華',
    duties: 'x', style: 'x', autonomy: 'x', mustConfirm: 'x', handoff: 'x',
  });
  assert.equal(huaAi.status, 201, JSON.stringify(huaAi.body));
  assert.notEqual(huaAi.body.shortCode, huaA.shortCode);

  assert.equal((await call(null, '/api/auth/invite', 'POST', { token: inv2.body.url.split('/invite/')[1], name: '小華' })).body.error.code, 'NAME_TAKEN');
  assert.equal((await call(boss.token, `/api/participants/${huaA.participantId}/projects`, 'PUT', { projects: ['預設專案', '第二專案'] })).body.error.code, 'NAME_TAKEN');

  // 2. API @ 解析與 400 AMBIGUOUS_MENTION
  const postAll = (tok, text, extra = {}) => call(tok, '/api/messages', 'POST', { project: 'all', requestId: 'dup_' + Math.random(), text, ...extra });
  const ambigRes = await postAll(boss.token, '請 @小華 看一下');
  assert.equal(ambigRes.status, 400);
  assert.equal(ambigRes.body.error.code, 'AMBIGUOUS_MENTION');
  assert.equal(ambigRes.body.error.candidates.length, 2);

  const codedRes = await postAll(boss.token, `請問 @小華·${huaA.shortCode} 進度如何`);
  assert.equal(codedRes.status, 201);
  assert.deepEqual(codedRes.body.recipients.map(r => r.participantId), [huaA.participantId]);
  const codedResB = await postAll(boss.token, `請 @小華·${huaAi.body.shortCode} 接續檢查`);
  assert.equal(codedResB.status, 201);
  assert.deepEqual(codedResB.body.recipients.map(r => r.participantId), [huaAi.body.participantId]);
  assert.equal((await call(boss.token, '/api/me', 'PATCH', { name: '小華' })).body.error.code, 'NAME_TAKEN');

  assert.equal((await call(j1.token, '/api/messages', 'POST', { project: '預設專案', requestId: 'dup_ha_p', text: '預設專案小華收到' })).status, 201);
  assert.equal((await call(j1.token, '/api/messages', 'POST', { project: 'all', requestId: 'dup_ha_all', text: '跨專案：預設專案小華回報' })).status, 201);
  const aiTok = aiToken(huaAi.body.participantId);
  assert.equal((await call(aiTok, '/api/messages', 'POST', { project: '第二專案', requestId: 'dup_ai1', text: '[完成] 【第二專案】第二專案小華完成' })).status, 201);
  assert.equal((await call(aiTok, '/api/messages', 'POST', { project: 'all', requestId: 'dup_ai_all', text: '跨專案：第二專案小華 AI 同步進度' })).status, 201);
  console.log('dup-name-test：全部通過');
} finally {
  await kit.stop();
}
