// 流程步驟「等外面觸發」：步驟開始時給一次性回報網址，外面打進來就過關或找人
// 1. 存檔：trigger 不能重跑；不用連線也能存
// 2. 回報網址只給專案負責人（AI、一般成員拿不到）；簽章不對 404；成功就過關、連結放卡上；用過就不能改口
// 3. 回報失敗：找人決定；再跑一次給新網址，舊的作廢
// 4. 期限到了沒打進來：找人決定
// 5. 全部暫停時：直接找人
// 用法：node scripts/flow-trigger-test.js
import assert from 'node:assert/strict';
import { startKit, until } from './browser-kit.js';

process.env.SCHEDULE_EVERY_MS = '300';
process.env.FLOW_EXT_TEST_ORIGIN = 'http://127.0.0.1:9';
const kit = await startKit('external-trigger');
try {
  const join = async (name, role) => (await kit.call(null, '/api/join', 'POST', { name, role })).body;
  const owner = await join('管理員', 'PO'), qa = await join('品管', 'QA'), qaId = qa.participant.participantId;
  const pj = (await kit.call(owner.token, '/api/projects')).body.items[0].id, P = encodeURIComponent(pj), wf = `/api/projects/${P}/workflow`, EXT = `/api/projects/${P}/flow-ext`;
  const ok = (r, m = '') => { assert.ok(r.status < 300, m + ' ' + r.status + JSON.stringify(r.body)); return r.body; };
  const code = (r, status, err, m = '') => { assert.equal(r.status, status, m + ' ' + JSON.stringify(r.body)); if (err) assert.equal(r.body.error?.code, err, m); return r.body; };
  ok(await kit.call(owner.token, `/api/participants/${qaId}/projects`, 'PUT', { projects: [pj] }));
  const r0 = await kit.call(owner.token, '/api/my-ais', 'POST', { name: 'PG一號', projects: [pj], roleKey: 'PG', role: 'PG', duties: 'd', style: 's', autonomy: 'a', mustConfirm: 'm', handoff: 'h' });
  const pg = { id: r0.body.participantId, token: await kit.aiToken(r0.body.participantId) };
  const base = { skipWhen: 'never', approval: { required: false, count: 1, allowAuthor: false, eligibleIds: [] } };
  const v2 = (id, deps, extra = {}) => ({ ...base, id, name: id, action: 'custom', assignee: { kind: 'role', id: 'PG' }, dependsOn: deps, version: 2, ...extra });
  const trig = (extra = {}) => ({ name: '等 CI', auto: { type: 'trigger', timeoutMin: 5, fail: { kind: 'lead' }, ...extra } });
  let n = 0, fn = 0;
  const put = async steps => kit.call(owner.token, wf, 'PUT', { mode: 'configured', baseRevision: (await kit.call(owner.token, wf)).body.revision, repositories: [], flows: [{ id: 'main' + (++fn), name: '交付', cardTypes: [], isDefault: true, emergency: false, steps }] });
  const newCard = async title => (await kit.call(pg.token, '/api/cards', 'POST', { project: pj, title, requestId: 'p583-' + (++n), ownerId: pg.id, status: '進行中' })).body.cardId;
  const stOf = async (id, s, t = owner.token) => (await kit.call(t, `/api/cards/${id}`)).body.workflow.steps.find(x => x.stepId === s);
  const start = async title => { const c = await newCard(title); ok(await kit.call(pg.token, `/api/cards/${c}/steps`, 'POST', { stepId: 'a', status: 'done' })); return c; };
  const hit = (path, body) => kit.call(null, path, 'POST', body);
  const asks = async () => (await kit.call(owner.token, '/api/notifications?status=pending&limit=50')).body.items.filter(x => /自動步驟失敗/.test(x.preview || ''));
  ok(await kit.call(owner.token, `/api/projects/${P}/flow-v2`, 'PUT', { on: true }));

  // ---- 1. 存檔 ----
  code(await put([v2('a', []), v2('t', ['a'], trig({ retry: 1 }))]), 400, null, '等外面觸發不能重跑');
  ok(await put([v2('a', []), v2('t', ['a'], trig()), v2('z', ['t'])]), '沒有任何連線也能存');

  // ---- 2. 回報網址與成功 ----
  const c1 = await start('成功');
  let s = await stOf(c1, 't');
  assert.equal(s.auto.type, 'trigger'); assert.equal(s.auto.state, 'running', '專案沒開連線也照樣等 ' + JSON.stringify(s.auto));
  assert.match(s.auto.callback, /^\/api\/flow-callback\/run_[A-Za-z0-9_-]+\/[0-9a-f]{64}$/, '專案負責人拿得到網址');
  assert.ok(s.auto.deadline, '有期限');
  assert.equal((await stOf(c1, 't', qa.token)).auto.callback, undefined, '一般成員拿不到');
  assert.equal((await stOf(c1, 't', pg.token)).auto.callback, undefined, 'AI 拿不到');
  const mcp = JSON.stringify((await kit.call(pg.token, '/api/mcp', 'POST', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'aigile_card_get', arguments: { cardId: c1, full: true } } })).body);
  assert.ok(mcp.includes('等 CI') && !mcp.includes('flow-callback'), 'MCP 也拿不到');
  const url1 = s.auto.callback;
  code(await hit(url1.replace(/[0-9a-f]{64}$/, '0'.repeat(64)), { ok: true }), 404, 'NOT_FOUND', '簽章不對');
  code(await hit(url1, { ok: 'yes' }), 400, null, 'ok 要是 true／false');
  ok(await hit(url1, { ok: true, note: 'CI 綠了', link: 'https://ci.example.com/run/1' }));
  s = await stOf(c1, 't');
  assert.equal(s.status, 'done'); assert.equal(s.auto.link, 'https://ci.example.com/run/1'); assert.equal(s.auto.callback, undefined, '用過就不給');
  assert.equal((await stOf(c1, 'z')).status, 'ready', '下一步開始');
  assert.equal(ok(await hit(url1, { ok: true })).repeated, true, '重送同樣結果不重算');
  code(await hit(url1, { ok: false }), 409, 'CLOSED', '用過不能改口');
  const inbound = ok(await kit.call(owner.token, EXT + '/deliveries')).items.filter(r => r.kind === 'inbound' && r.card === c1);
  assert.equal(inbound.length, 1, '同一筆回報的紀錄只寫一次');
  const detail = ok(await kit.call(owner.token, EXT + '/deliveries/' + inbound[0].id));
  assert.equal(detail.request.body.note, 'CI 綠了');
  assert.ok(!JSON.stringify(detail).includes(url1.split('/').at(-1)), '送出紀錄不能含回報簽章');

  // ---- 3. 回報失敗、再跑一次 ----
  const c2 = await start('失敗');
  const url2 = (await stOf(c2, 't')).auto.callback;
  ok(await hit(url2, { ok: false, note: 'build 紅了' }));
  s = await stOf(c2, 't');
  assert.equal(s.auto.state, 'failed'); assert.equal(s.auto.result, 'build 紅了'); assert.equal(s.auto.canDecide, true);
  await until(async () => (await asks()).length === 1, 8000, '找專案負責人決定');
  ok(await kit.call(owner.token, `/api/cards/${c2}/steps/t/auto`, 'POST', { choice: 'retry' }));
  s = await stOf(c2, 't');
  assert.equal(s.auto.state, 'running'); assert.ok(s.auto.callback && s.auto.callback !== url2, '再跑一次給新網址');
  code(await hit(url2, { ok: true }), 409, 'CLOSED', '舊網址作廢');
  ok(await hit(s.auto.callback, { ok: true }));
  assert.equal((await stOf(c2, 't')).status, 'done');

  // ---- 4. 期限到了 ----
  const c3 = await start('逾時');
  const url3 = (await stOf(c3, 't')).auto.callback;
  kit.sql("UPDATE flow_runs SET next_at = 0 WHERE kind = 'trigger' AND state = 'waiting'");
  await until(async () => (await stOf(c3, 't')).auto.state === 'failed', 8000, '期限到了算失敗');
  assert.equal((await stOf(c3, 't')).auto.result, '期限到了，外面沒有打進來');
  code(await hit(url3, { ok: true }), 409, 'CLOSED', '過期的網址不能用');

  // ---- 5. 全部暫停 ----
  ok(await kit.call(owner.token, EXT + '/connections', 'POST', { name: '建置', url: 'http://127.0.0.1:9/x', allowHttp: true }));
  ok(await kit.call(owner.token, EXT, 'PUT', { on: false }));
  const c4 = await start('暫停');
  s = await stOf(c4, 't');
  assert.equal(s.auto.state, 'failed'); assert.equal(s.auto.result, '專案的連線與腳本全部暫停中'); assert.equal(s.auto.callback, undefined);
  console.log('flow-trigger-test：全部通過');
} finally { await kit.stop(); }
