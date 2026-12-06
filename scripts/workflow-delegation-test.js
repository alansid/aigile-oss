// DEMO-1 第 1 點：代理同意與轉給別人同意自動測試＋1280 截圖
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startKit, until, sleep } from './browser-kit.js';

const outDir = process.env.SHOT_DIR;
if (outDir) fs.mkdirSync(outDir, { recursive: true });

const kit = await startKit('plat576del');
try {
  const { call, BASE } = kit;
  const p1 = (await call(null, '/api/join', 'POST', { name: '專案管理員', role: 'PO' })).body;
  const p2 = (await call(null, '/api/join', 'POST', { name: '代理人小王', role: 'UX' })).body;
  const p3 = (await call(null, '/api/join', 'POST', { name: '小陳', role: 'PG' })).body;
  const { id: pj, slug } = (await call(p1.token, '/api/projects')).body.items[0];
  await call(p1.token, `/api/participants/${p2.participant.participantId}/projects`, 'PUT', { projects: [pj] });
  await call(p1.token, `/api/participants/${p3.participant.participantId}/projects`, 'PUT', { projects: [pj] });
  const ai = (await call(p1.token, '/api/my-ais', 'POST', { name: 'PO助手', projects: [pj], roleKey: 'PO', role: '產品負責', duties: 'd', style: 's', autonomy: 'a', mustConfirm: 'm', handoff: 'h' })).body;
  const aiTok = await kit.aiToken(ai.participantId);

  // 1. 代理設定驗證：AI 不能設定、不能指定 AI 或自己
  assert.equal((await call(aiTok, '/api/me/delegation', 'PUT', { toId: p2.participant.participantId })).status, 403);
  assert.equal((await call(p1.token, '/api/me/delegation', 'PUT', { toId: ai.participantId })).status, 400);
  assert.equal((await call(p1.token, '/api/me/delegation', 'PUT', { toId: p1.participant.participantId })).status, 400);

  const now = Date.now();
  const iso = shift => new Date(now + shift).toISOString();
  kit.sql('INSERT INTO app_settings (key,value) VALUES (?,?)', 'delegation:' + p1.participant.participantId, JSON.stringify({ toId: p2.participant.participantId, from: iso(-60_000) }));
  const legacy = (await call(p1.token, '/api/me/delegation')).body.delegation;
  assert.equal(legacy.id, 'legacy');
  assert.equal(legacy.scope, 'standard');
  assert.equal((await call(p1.token, '/api/me/delegation', 'PUT', { id: legacy.id, end: true })).status, 200);
  assert.equal((await call(p1.token, '/api/me/delegation', 'PUT', { toId: p2.participant.participantId })).status, 400, '新代理的結束時間必填');
  const dSet = await call(p1.token, '/api/me/delegation', 'PUT', {
    toId: p2.participant.participantId,
    from: iso(-60_000),
    until: iso(3600_000),
    project: pj,
    scope: 'all',
  });
  assert.equal(dSet.status, 200);
  const scheduled = { toId: p3.participant.participantId, from: iso(7200_000), until: iso(10_800_000) };
  assert.equal((await call(p1.token, '/api/me/delegation', 'PUT', { ...scheduled, from: iso(10_000) })).status, 409, '拒絕重疊期間');
  assert.equal((await call(p1.token, '/api/me/delegation', 'PUT', scheduled)).status, 200);
  assert.deepEqual((await call(p1.token, '/api/me/delegation')).body.delegations.map(row => row.status).sort(), ['active', 'ended', 'scheduled']);

  const P = encodeURIComponent(pj);
  await call(p1.token, `/api/projects/${P}/flow-v2`, 'PUT', { on: true });
  const wf0 = (await call(p1.token, `/api/projects/${P}/workflow`)).body;
  const base = { skipWhen: 'never', when: 'always', conditions: { before: [], pass: [] }, approval: { required: false, count: 1, allowAuthor: false, eligibleIds: [] } };
  const s1 = { ...base, id: 's1', name: '設計確認', action: 'custom', scope: 'card', assignee: { kind: 'person', id: p3.participant.participantId }, completion: 'manual', dependsOn: [], version: 2, conditions: { before: [], pass: [{ id: 'ok1', type: 'approve', who: [{ kind: 'person', id: p1.participant.participantId }], mode: 'all' }] } };
  const s2 = { ...base, id: 's2', name: '提交', action: 'commit', scope: 'card', assignee: { kind: 'person', id: p3.participant.participantId }, completion: 'manual', dependsOn: ['s1'], version: 2, approval: { required: true, count: 1, allowAuthor: false, eligibleIds: [p1.participant.participantId] } };
  await call(p1.token, `/api/projects/${P}/workflow`, 'PUT', { mode: 'configured', baseRevision: wf0.revision, repositories: [], flows: [{ id: 'main', name: '交付', cardTypes: [], isDefault: true, emergency: false, steps: [s1, s2] }] });

  // Card 1: p2 acts as delegate for p1 on s1 ("某人代某人" in log)
  const c1 = (await call(p1.token, '/api/cards', 'POST', { requestId: 'c576d-1', project: pj, type: '工作', title: '代理同意測試卡', ownerId: p3.participant.participantId, status: '待處理' })).body;
  await call(p3.token, `/api/cards/${c1.cardId}/steps`, 'POST', { stepId: 's1', status: 'done' });
  const todo = async member => (await call(member.token, '/api/flow-v2/delegated')).body.items;
  assert.ok((await todo(p1)).some(item => item.cardId === c1.cardId && item.delegate === '代理人小王'));
  assert.ok((await todo(p2)).some(item => item.cardId === c1.cardId && item.owner === '專案管理員'));
  const dApprove = await call(p2.token, `/api/cards/${c1.cardId}/steps/s1/decide`, 'POST', { conditionId: 'ok1', result: 'approve' });
  assert.equal(dApprove.status, 200, JSON.stringify(dApprove.body));
  assert.ok(!(await todo(p1)).some(item => item.cardId === c1.cardId && item.stepId === 's1'));
  assert.ok(!(await todo(p2)).some(item => item.cardId === c1.cardId && item.stepId === 's1'));
  const detail1 = (await call(p1.token, `/api/cards/${c1.cardId}`)).body;
  assert.ok((detail1.log || []).some(l => l.text.includes('代理人小王 代 專案管理員')), 'log must record 某人代某人');

  // 結束代理只撤掉日後的權限，已經代按的那一票及其紀錄都還在。
  assert.equal((await call(p1.token, '/api/me/delegation', 'PUT', { id: dSet.body.delegation.id, end: true })).status, 200);
  const oldApproval = (await call(p1.token, `/api/cards/${c1.cardId}`)).body.workflow.steps.find(s => s.stepId === 's1').conditions[0];
  assert.equal(oldApproval.have, 1);
  const history = (await call(p1.token, `/api/me/delegation/${dSet.body.delegation.id}/history`)).body;
  assert.equal(history.items.length, 1);
  const c2 = (await call(p1.token, '/api/cards', 'POST', { requestId: 'c576d-2', project: pj, type: '工作', title: '過期與轉交測試卡', ownerId: p3.participant.participantId, status: '待處理' })).body;
  await call(p3.token, `/api/cards/${c2.cardId}/steps`, 'POST', { stepId: 's1', status: 'done' });
  assert.equal((await call(p2.token, `/api/cards/${c2.cardId}/steps/s1/decide`, 'POST', { conditionId: 'ok1', result: 'approve' })).status, 403);

  // 3. 轉給別人同意（要寫原因）；p3 轉給 p2，或 p1 轉給 p2
  assert.equal((await call(p1.token, `/api/cards/${c2.cardId}/steps/s1/transfer`, 'POST', { conditionId: 'ok1', toId: p2.participant.participantId, reason: '  ' })).status, 400);
  const xfer = await call(p1.token, `/api/cards/${c2.cardId}/steps/s1/transfer`, 'POST', { conditionId: 'ok1', toId: p2.participant.participantId, reason: '今天請假，請小王代審' });
  assert.equal(xfer.status, 200, JSON.stringify(xfer.body));
  // 平台保護可以轉給同專案人類，仍需核對 SHA。
  await call(p2.token, `/api/cards/${c2.cardId}/steps/s1/decide`, 'POST', { conditionId: 'ok1', result: 'approve' });
  const sha = 'b'.repeat(40), pathFor = (card, action) => `/api/cards/${card.cardId}/steps/s2/${action}`;
  assert.equal((await call(p3.token, pathFor(c2, 'report'), 'POST', { conditionId: 'sys', items: [{ key: 'sha', value: sha }] })).status, 200);
  assert.equal((await call(p2.token, pathFor(c2, 'protect'), 'POST', { choice: 'approve', sha })).status, 403);
  assert.equal((await call(p1.token, pathFor(c2, 'transfer'), 'POST', { conditionId: 'sys', toId: p2.participant.participantId, reason: '代理同意測試' })).status, 200);
  assert.equal((await call(p1.token, pathFor(c2, 'protect'), 'POST', { choice: 'approve', sha })).status, 403);
  assert.equal((await call(p2.token, pathFor(c2, 'protect'), 'POST', { choice: 'approve', sha: 'a'.repeat(40) })).status, 409);
  assert.equal((await call(aiTok, pathFor(c2, 'protect'), 'POST', { choice: 'approve', sha })).status, 403);
  const protectedApproval = await call(p2.token, pathFor(c2, 'protect'), 'POST', { choice: 'approve', sha });
  assert.equal(protectedApproval.status, 200, JSON.stringify(protectedApproval.body));
  const vote = protectedApproval.body.steps.find(step => step.stepId === 's2').conditions.find(row => row.id === 'sys').approval;
  assert.equal(vote.have, 1);
  assert.equal(vote.by[0].onBehalf, p1.participant.participantId);

  // 4. 瀏覽器 1280 截圖：個人設定「代理同意」+ 卡片「轉給別人同意」按鈕與彈窗
  assert.equal((await call(p1.token, '/api/me/delegation', 'PUT', {
    toId: p2.participant.participantId,
    from: iso(-60_000),
    until: iso(3600_000),
    scope: 'all',
  })).status, 200);
  const c3 = (await call(p1.token, '/api/cards', 'POST', { requestId: 'c576d-3', project: pj, type: '工作', title: '畫面截圖測試卡', ownerId: p3.participant.participantId, status: '待處理' })).body;
  await call(p3.token, `/api/cards/${c3.cardId}/steps`, 'POST', { stepId: 's1', status: 'done' });

  const { cdp, js } = await kit.browser(1280, 900);
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  const shot = async name => {
    if (!outDir) return;
    const { result } = await cdp('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(outDir, name), Buffer.from(result.data, 'base64'));
  };
  await cdp('Page.navigate', { url: BASE + '/' });
  await until(() => js('document.readyState === "complete"'), 15000, 'page load');
  await js(`localStorage.setItem('aigile-switch-token', ${JSON.stringify(p1.token)}); true`);
  await cdp('Page.navigate', { url: BASE + '/p/' + encodeURIComponent(slug) + '/work' });
  await until(() => js(`!!document.querySelector('[data-card="${c3.cardId}"]')`), 15000, 'card');
  await js(`document.querySelector('[data-card="${c3.cardId}"]').click();`);
  await until(() => js(`!!document.querySelector('[data-act="flow-v2-transfer"]')`), 15000, 'transfer btn');
  await js(`document.querySelector('[data-act="flow-v2-transfer"]').click();`);
  await until(() => js(`!!document.querySelector('#flow-xfer-form')`), 10000, 'transfer modal');
  await sleep(150);
  await shot('transfer-modal-1280.png');
  await js(`document.querySelector('[data-close]').click();`);
  await sleep(150);

  // Open personal settings -> delegation tab
  await js(`document.querySelector('.topbar .av-btn').click()`);
  await until(() => js(`!!document.querySelector('#av-menu [data-av="settings"]')`), 5000, 'settings menu');
  await js(`document.querySelector('#av-menu [data-av="settings"]').click()`);
  await until(() => js(`!!document.querySelector('[data-set-tab="delegation"]')`), 15000, 'delegation tab');
  await js(`document.querySelector('[data-set-tab="delegation"]').click(); true`);
  await until(() => js(`!!document.querySelector('[data-del-form]')`), 15000, 'delegation form');
  await js(`document.querySelector('.set-panes').scrollTop = 0; true`);
  await sleep(150);
  await shot('delegation-settings-1280.png');
  await js(`document.querySelector('.set-panes').scrollTop = document.querySelector('[data-my-delegation] .del-list').offsetTop; true`);
  await sleep(150);
  await shot('delegation-history-1280.png');

  console.log('plat576-delegate-test：全部通過');
} finally {
  await kit.stop();
}
