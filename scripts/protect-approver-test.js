// 新版流程的平台保護認對人、認對版本
// 1. 誰能同意：照那一步「@誰 同意」寫的人；沒寫就專案負責人。一般成員回同意不算，請示上列出「不算」；flowText 的等誰同意跟著改
// 2. 推、部署：同意的 SHA 要是這一步交的（部署沒交就看推主分支交的）；不一樣不能標完成，說明要用交的 SHA 重新請示
// 3. 退回重做後保護重來
// 4. 舊流程（沒開新版）照舊：專案裡的人類都能同意
// 5. 網頁：請示上「○○ 不在能同意的人裡，不算」
// 用法：node scripts/protect-approver-test.js
import assert from 'node:assert/strict';
import { startKit, findBrowser, until } from './browser-kit.js';

const A = 'a'.repeat(40), B = 'b'.repeat(40);
const kit = await startKit('protwho');
try {
  const { call } = kit;
  const ok = (r, msg) => { assert.ok(r.status < 300, `${msg || ''} ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
  const code = (r, err, msg) => { assert.equal(r.body.error?.code, err, `${msg || ''} ${r.status} ${JSON.stringify(r.body)}`); return r.body.error; };
  const join = async (name, role) => (await call(null, '/api/join', 'POST', { name, role })).body;
  const liu = await join('王小明', 'PO'), L = liu.participant.participantId; // 第一位＝管理員（專案負責人）
  const pj = (await call(liu.token, '/api/projects')).body.items[0].id, P = encodeURIComponent(pj), wf = `/api/projects/${P}/workflow`;
  const ming = await join('阿明', '行銷'), M = ming.participant.participantId;
  const mei = await join('小美', 'UX'), MEI = mei.participant.participantId;
  for (const id of [M, MEI]) ok(await call(liu.token, `/api/participants/${id}/projects`, 'PUT', { projects: [pj] }));
  ok(await call(liu.token, `/api/participants/${MEI}/project-roles`, 'PUT', { roles: { [pj]: 'UX' } }));
  const mkAi = async (name, roleKey) => { const r = ok(await call(liu.token, '/api/my-ais', 'POST', { name, projects: [pj], roleKey, role: roleKey, duties: 'd', style: 's', autonomy: 'a', mustConfirm: 'm', handoff: 'h' })); return { id: r.participantId, token: kit.aiToken(r.participantId) }; };
  const pg = await mkAi('小程', 'PG');
  const base = { skipWhen: 'never', scope: 'card', completion: 'manual', when: 'always', version: 2, assignee: { kind: 'person', id: pg.id } };
  const appr = req => ({ required: !!req, count: 1, allowAuthor: false, eligibleIds: [] });
  const S = (id, action, dependsOn, req, pass = []) => ({ ...base, id, name: id, action, dependsOn, conditions: { before: [], pass }, approval: appr(req) });
  const sha = id => ({ id: id + '_s', type: 'check', items: [{ key: 'sha', label: '版本' }], onMissing: 'block' });
  const who = (id, w) => ({ id, type: 'approve', who: w, mode: 'any' });
  // 提交寫 @王小明 同意；推寫 @UX 同意（角色）；部署沒寫＝專案負責人
  const steps = [S('dev', 'develop', []), S('commit', 'commit', ['dev'], true, [sha('commit'), who('ok', [{ kind: 'person', id: L }])]),
    S('push', 'pushMain', ['commit'], true, [sha('push'), who('ok2', [{ kind: 'role', id: 'UX' }])]), S('dep', 'deploy', ['push'], true)];
  const put = async flows => ok(await call(liu.token, wf, 'PUT', { mode: 'configured', baseRevision: (await call(liu.token, wf)).body.revision, repositories: [], flows }));
  await put([{ id: 'main', name: '交付', cardTypes: [], isDefault: true, emergency: false, steps }]);
  ok(await call(liu.token, `/api/projects/${P}/flow-v2`, 'PUT', { on: true }));
  let n = 0;
  const card = async () => ok(await call(pg.token, '/api/cards', 'POST', { project: pj, title: '卡 ' + (++n), requestId: 'c' + n, ownerId: pg.id, status: '進行中' })).cardId;
  const ask = async (c, text) => ok(await call(pg.token, '/api/messages', 'POST', { project: pj, text: `[需確認] ${c} 好了\n${text}`, requestId: 'm' + (++n), cardId: c }));
  const reply = async (t, m, text) => ok(await call(t, '/api/messages', 'POST', { project: pj, text: '[回覆] ' + text, replyToMessageId: m.messageId, requestId: 'r' + (++n) }));
  const mark = (c, stepId) => call(pg.token, `/api/cards/${c}/steps`, 'POST', { stepId, status: 'done' });
  const report = (c, stepId, v) => call(pg.token, `/api/cards/${c}/steps/${stepId}/report`, 'POST', { conditionId: stepId + '_s', items: [{ key: 'sha', value: v }] });
  const wfOf = async (c, t = liu.token) => (await call(t, `/api/cards/${c}`)).body.workflow;
  const sys = async (c, id) => (await wfOf(c)).steps.find(s => s.stepId === id).conditions.find(x => x.type === 'protect');
  const names = list => (list || []).map(p => p.name).sort();
  const approvalsOf = async m => (await call(liu.token, `/api/messages/${m.messageId}`)).body.approvals;
  const decide = (c, stepId, cid, result, reason) => call(liu.token, `/api/cards/${c}/steps/${stepId}/decide`, 'POST', { conditionId: cid, result, reason });

  // ---- 1. 誰能同意 ----
  const c = await card();
  ok(await mark(c, 'dev'));
  let p = await sys(c, 'commit');
  assert.deepEqual(names(p.eligible), ['王小明'], '提交只認寫的人 ' + JSON.stringify(p.eligible));
  assert.match((await wfOf(c, pg.token)).flowText, /請同意 commit/, '輪到 PG 發請示');
  let m = await ask(c, `請同意 commit：${A}`);
  await reply(ming.token, m, `同意 commit：${A}`);
  p = await sys(c, 'commit');
  assert.deepEqual([p.state, p.approval.have], ['waiting', 0], '一般成員同意不算');
  let ap = (await approvalsOf(m))[0];
  assert.deepEqual([ap.have, ap.done, names(ap.notCounted), names(ap.missing)], [0, false, ['阿明'], ['王小明']], '請示上列出不算的人 ' + JSON.stringify(ap));
  code(await mark(c, 'commit'), 'CONDITIONS_PENDING', '還沒交 SHA');
  ok(await report(c, 'commit', A));
  code(await mark(c, 'commit'), 'APPROVAL_REQUIRED', '阿明同意不能標完成');
  await reply(liu.token, m, `同意 commit：${A}`);
  assert.equal((await sys(c, 'commit')).state, 'passed', '寫的人同意才過');
  ok(await mark(c, 'commit'));

  // ---- 3. 提交同意一次就過寫的人同意平台保護＝這一步的點頭，卡上不用再按；退回重做後保護重來由 plat595 第 2 段驗 ----
  assert.equal((await wfOf(c)).steps.find(s => s.stepId === 'commit').status, 'done', '同意一次，標完成就過');
  ok(await decide(c, 'commit', 'ok', 'approve'), '再按一次照舊回卡片（不報錯）');

  // ---- 1 續：推寫角色 UX；部署沒寫＝專案負責人 ----
  p = await sys(c, 'push');
  assert.deepEqual(names(p.eligible), ['小美'], '推只認 UX 角色的人 ' + JSON.stringify(p.eligible));
  assert.match((await wfOf(c, pg.token)).flowText, /請同意 push/);
  // ---- 2. 推：SHA 要對上交的 ----
  ok(await report(c, 'push', A));
  m = await ask(c, `請同意 push：${B}`);
  await reply(liu.token, m, `同意 push：${B}`);
  assert.equal((await sys(c, 'push')).approval.have, 0, '專案負責人沒寫在推的同意人裡也不算');
  await reply(mei.token, m, `同意 push：${B}`);
  p = await sys(c, 'push');
  assert.deepEqual([p.state, p.approval.have, p.approval.by, names(p.approval.missing), p.approval.shaMismatch],
    ['waiting', 0, [], ['小美'], { asked: [B], reported: A }], '錯版本不計票，小美仍可核准正確版本');
  ap = (await approvalsOf(m))[0];
  assert.deepEqual([ap.have, ap.done, ap.shaMismatch], [1, false, { asked: [B], reported: A }], '請示上也標出版本對不上 ' + JSON.stringify(ap));
  let e = code(await mark(c, 'push'), 'APPROVAL_REQUIRED', 'SHA 不一樣不能標完成');
  assert.match(e.message, /跟這一步交的 SHA（aaaaaaa）不一樣/);
  assert.match((await wfOf(c, pg.token)).flowText, /同意的版本跟這一步交的 SHA（aaaaaaa）不一樣，不算；用交的 SHA 重新發請示/, 'flowText 說要重新請示');
  code(await call(mei.token, `/api/cards/${c}/steps/push/protect`, 'POST', { choice: 'approve', sha: B }), 'SHA_MISMATCH', '卡上也不能拿舊版本同意');
  m = await ask(c, `請同意 push：${A}`);
  await reply(mei.token, m, `同意 push：${A}`);
  p = await sys(c, 'push');
  assert.deepEqual([p.state, p.approval.have, p.approval.shaMismatch], ['passed', 1, undefined], '同一位核准交付版本後才計一票');
  ok(await mark(c, 'push'));
  ok(await call(mei.token, `/api/cards/${c}/steps/push/decide`, 'POST', { conditionId: 'ok2', result: 'approve' }), '卡上那顆同意也是小美');
  // 部署沒交 SHA：對上推交的
  p = await sys(c, 'dep');
  assert.deepEqual(names(p.eligible), ['王小明'], '沒寫＝專案負責人');
  m = await ask(c, `請同意 部署：${B}`);
  await reply(ming.token, m, `同意 部署：${B}`);
  await reply(liu.token, m, `同意 部署：${B}`);
  p = await sys(c, 'dep');
  assert.deepEqual([p.state, p.approval.have, p.approval.by, p.approval.shaMismatch?.reported],
    ['waiting', 0, [], A], '部署沿用推送交件版本，錯版本同樣不計票');
  const depMsg = m;
  code(await mark(c, 'dep'), 'APPROVAL_REQUIRED');
  m = await ask(c, `請同意 部署：${A}`);
  await reply(liu.token, m, `同意 部署：${A}`);
  assert.equal((await sys(c, 'dep')).approval.have, 1, '部署只計正確版本的一票');
  ok(await mark(c, 'dep'));

  // ---- 5. 網頁：請示上列出不算的人 ----
  const c5 = await card();
  ok(await mark(c5, 'dev'));
  const m5 = await ask(c5, `請同意 commit：${A}`);
  await reply(ming.token, m5, `同意 commit：${A}`);
  if (findBrowser()) {
    const { js, login } = await kit.browser(1280, 900);
    await login(liu.token, '/p/main');
    const t = await until(() => js(`(() => { const el = document.querySelector('[data-message-id="${m5.messageId}"] [data-not-counted], [data-msg-id="${m5.messageId}"] [data-not-counted]') || [...document.querySelectorAll('[data-not-counted]')][0]; return el ? el.innerText : ''; })()`), 15000, '不算的提示');
    assert.match(t, /阿明 不在能同意的人裡，不算/);
    const t2 = await until(() => js(`(() => [...document.querySelectorAll('[data-sha-mismatch]')].map(x => x.innerText).join('|'))()`), 15000, '版本不同的提示');
    assert.match(t2, /跟卡上交的版本 aaaaaaa 不同，不算/);
    assert.ok(depMsg.messageId);
  } else console.log('略過網頁：找不到瀏覽器');

  // ---- 4. 舊流程照舊：關掉新版，專案裡的人類都能同意 ----
  ok(await call(liu.token, `/api/projects/${P}/flow-v2`, 'PUT', { on: false }));
  await put([{ id: 'main', name: '交付', cardTypes: [], isDefault: true, emergency: false, steps: [{ ...S('dev', 'develop', []), version: undefined, conditions: undefined }, { ...S('push', 'pushMain', ['dev'], true), version: undefined, conditions: undefined }] }]);
  const c4 = await card();
  ok(await mark(c4, 'dev'));
  m = await ask(c4, `請同意 push：${A}`);
  await reply(ming.token, m, `同意 push：${A}`);
  ap = (await approvalsOf(m))[0];
  assert.deepEqual([ap.have, ap.done], [1, true], '舊流程一般成員同意照舊算 ' + JSON.stringify(ap));
  console.log('平台保護認對人、認對版本：通過');
} finally {
  await kit.stop();
}
