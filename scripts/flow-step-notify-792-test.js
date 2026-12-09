// 回歸測試（PLAT-792）：
// 1. 步驟（含發 npm 這類系統/部署步驟）設「做完 → Webhook 連線」，實際走一張卡，外部 Webhook 真的收到請求。
// 2. 決策點設「決定後 → 群組」，選出答案後群組通知內容寫出選了哪一項。
// 3. 連線被刪後，流程編輯存檔不擋（原本指向該連線的通知仍可保留並儲存）。
import './test-home.mjs';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startKit } from './browser-kit.js';

const received = [];
const hookServer = http.createServer((req, res) => {
  let body = '';
  req.on('data', chunk => { body += chunk; });
  req.on('end', () => {
    received.push({ method: req.method, url: req.url, body });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"ok":true}');
  });
});
await new Promise(resolve => hookServer.listen(0, '127.0.0.1', resolve));
const port = hookServer.address().port;
const origin = `http://127.0.0.1:${port}`;
process.env.FLOW_EXT_TEST_ORIGIN = origin;

const kit = await startKit('flow-step-notify-792');
try {
  const { call, get } = kit;
  const ok = r => {
    assert.ok(r.status < 300, `${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };

  const owner = await kit.deviceJoin('劉昱志', 'owner-792');
  const ownerId = owner.participant.participantId;
  const project = ok(await call(owner.token, '/api/projects')).items[0].id;
  const pjPath = '/api/projects/' + encodeURIComponent(project);

  // 1. 建立一條送通知連線（模擬 Discord webhook），並開啟專案對外連線
  const createdExt = ok(await call(owner.token, `${pjPath}/flow-ext/connections`, 'POST', {
    name: 'Discord 部署通知',
    kind: 'notify',
    url: `${origin}/discord-hook`,
    allowHttp: true,
    turnOn: true,
    body: { mode: 'text', text: '{{card}}「{{step}}」{{event}}' },
  }));
  const connId = createdExt.created;
  assert.ok(connId, '應回傳新連線 ID');

  // 2. 設流程：決策點（決定後通知群組）→ 發 npm（做完通知 Discord 連線）
  ok(await call(owner.token, `${pjPath}/flow-v2`, 'PUT', { on: true }));
  const wfBefore = ok(await call(owner.token, `${pjPath}/workflow`));
  const stepBase = {
    version: 2, scope: 'card', completion: 'manual', skipWhen: 'never',
    approval: { required: false, count: 1, allowAuthor: true, eligibleIds: [] },
    conditions: { before: [], pass: [] },
  };
  const flows = [{
    id: 'deploy-792', name: '部屬流程', cardTypes: [], isDefault: true, emergency: false,
    steps: [
      {
        ...stepBase, id: 'decide', name: '要發嗎？', kind: 'decision', action: 'custom', dependsOn: [],
        assignee: { kind: 'person', id: ownerId },
        decision: { who: [{ kind: 'person', id: ownerId }], options: [{ id: 'yes', label: '要發' }, { id: 'no', label: '先不發', end: true }] },
        hooks: [{ id: 'hk_dec', ev: 'done', to: { kind: 'group' } }],
      },
      {
        ...stepBase, id: 'npm', name: '發 npm', action: 'custom', dependsOn: ['decide'], via: { decide: ['yes'] },
        assignee: { kind: 'person', id: ownerId },
        hooks: [{ id: 'hk_npm', ev: 'done', to: { kind: 'conn', id: connId } }],
      },
    ],
  }];
  const wfSaved = ok(await call(owner.token, `${pjPath}/workflow`, 'PUT', {
    mode: 'configured', baseRevision: wfBefore.revision, repositories: [], flows,
  }));

  // 3. 實際走一張卡：選「要發」→ 群組通知寫出選了哪一項；標「發 npm」完成 → Webhook 真的收到
  const card = ok(await call(owner.token, '/api/cards', 'POST', {
    project, title: '2.0.6 發版', ownerId, status: '進行中', requestId: 'c792-1',
  }));
  ok(await call(owner.token, `/api/cards/${card.cardId}/steps/decide/choose`, 'POST', { optionId: 'yes', reason: '確認發布' }));

  const waitUntil = async (fn, ms = 5000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await fn()) return true;
      await new Promise(r => setTimeout(r, 50));
    }
    return false;
  };

  assert.ok(
    await waitUntil(() => !!get('SELECT text FROM messages WHERE text LIKE ?', `[通知] ${card.cardId}「要發嗎？」決定後（選了「要發」）%`)),
    '決策點決定後的群組通知應寫出選了哪一項',
  );

  ok(await call(owner.token, `/api/cards/${card.cardId}/steps`, 'POST', { stepId: 'npm', status: 'done' }));
  assert.ok(
    await waitUntil(() => received.some(r => r.url === '/discord-hook')),
    '發 npm 做完後外部 Webhook 應真的收到通知',
  );
  const hit = received.find(r => r.url === '/discord-hook');
  assert.ok(hit.body.includes(card.cardId) && hit.body.includes('發 npm') && hit.body.includes('做完'), '收到的 Webhook 內容應包含卡號、步驟、事件：' + hit.body);

  // 4. 刪除該連線後，重新儲存流程不應被 Unknown connection 擋下
  ok(await call(owner.token, `${pjPath}/flow-ext/connections/${encodeURIComponent(connId)}`, 'DELETE'));
  ok(await call(owner.token, `${pjPath}/workflow`, 'PUT', {
    mode: 'configured', baseRevision: wfSaved.revision, repositories: [], flows,
  }));

  console.log('flow-step-notify-792-test passed');
} finally {
  await kit.stop();
  hookServer.close();
}
