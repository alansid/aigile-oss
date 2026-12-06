// 新版流程範本 API：建專案帶 flowTemplates 就套好新版流程；範本清單、草稿、從其他專案複製；草稿能存、舊專案不受影響
// 用法：node scripts/flow-templates-api-test.js
import assert from 'node:assert/strict';
import { startKit } from './browser-kit.js';

const kit = await startKit('flowtpl');
try {
  const owner = (await kit.call(null, '/api/join', 'POST', { name: '管理員', role: 'PO' })).body;
  const t = owner.token;
  const ok = (r, msg) => { assert.ok(r.status >= 200 && r.status < 300, (msg || '') + ' ' + r.status + ' ' + JSON.stringify(r.body)); return r.body; };
  const bad = (r, status, msg) => assert.equal(r.status, status, (msg || '') + ' ' + JSON.stringify(r.body));
  const pjOld = (await kit.call(t, '/api/projects')).body.items[0].id;

  // 沒帶 flowTemplates：跟以前一樣（沒流程、沒開關）
  const plain = ok(await kit.call(t, '/api/projects', 'POST', { name: '舊做法' }));
  const wfPlain = ok(await kit.call(t, `/api/projects/${encodeURIComponent(plain.id)}/workflow`));
  assert.equal(wfPlain.mode, 'auto');
  assert.equal(wfPlain.flowV2, false);
  bad(await kit.call(t, '/api/projects', 'POST', { name: '亂選', flowTemplates: ['nope'] }), 400, '不認得的範本');

  // 帶 flowTemplates：新版流程直接套好、開關是開的、開發做完接部屬
  const made = ok(await kit.call(t, '/api/projects', 'POST', { name: '新做法', flowTemplates: ['dev-full', 'deploy'] }));
  const P = encodeURIComponent(made.id), wf = `/api/projects/${P}/workflow`;
  const def = ok(await kit.call(t, wf));
  assert.equal(def.mode, 'configured');
  assert.equal(def.flowV2, true);
  assert.deepEqual(def.flows.map(f => f.name), ['開發流程（完整）', '部屬流程（平台＋開源）']);
  assert.equal(def.flows[0].isDefault, true);
  assert.equal(def.flows[0].after.flowId, def.flows[1].id);
  assert.ok(def.flows.every(f => f.steps.every(s => s.version === 2)));
  // 設定頁存回去要過驗證（沒改任何東西也一樣）
  const { flowV2: _a, textContext: _b, canEditFlows: _c, reviewCandidates: _d, ...payload } = def;
  void _a; void _b; void _c; void _d;
  ok(await kit.call(t, wf, 'PUT', { ...payload, baseRevision: def.revision }), '存回去');

  // 範本清單與草稿
  const list = ok(await kit.call(t, wf + '/templates')).items;
  assert.deepEqual(list.map(x => x.id), ['dev-full', 'dev-quick', 'deploy']);
  assert.ok(list.find(x => x.id === 'deploy').notes.some(n => n.role === 'REL'), '沒有 REL 角色要提示替代');
  bad(await kit.call(t, wf + '/templates/draft', 'POST', { templates: ['nope'] }), 400);
  const draft = ok(await kit.call(t, wf + '/templates/draft', 'POST', { templates: ['dev-quick'] }));
  assert.equal(draft.flows.length, 1);
  assert.notEqual(draft.flows[0].id, def.flows[0].id);

  // 把草稿加進舊專案：原本沒有流程 → 存得了；開關另外開（舊專案轉新版）
  const pOld = encodeURIComponent(plain.id);
  const before = ok(await kit.call(t, `/api/projects/${pOld}/workflow`));
  const draft2 = ok(await kit.call(t, `/api/projects/${pOld}/workflow/templates/draft`, 'POST', { templates: ['dev-quick'] }));
  ok(await kit.call(t, `/api/projects/${pOld}/workflow`, 'PUT', { mode: 'configured', baseRevision: before.revision, repositories: [], flows: draft2.flows }), '套用範本');
  ok(await kit.call(t, `/api/projects/${pOld}/flow-v2`, 'PUT', { on: true }));

  // 從其他專案複製：要是那個專案的成員；決策點換成專案負責人
  const copy = ok(await kit.call(t, wf + '/templates/draft', 'POST', { from: made.id }));
  assert.equal(copy.flows.length, 2);
  assert.ok(copy.flows.every(f => f.id !== def.flows[0].id && f.id !== def.flows[1].id));
  bad(await kit.call(t, wf + '/templates/draft', 'POST', { from: '不存在的專案' }), 403, '不是成員不能複製');
  void pjOld;
  console.log('flow-templates-api-test：全部通過');
} finally { await kit.stop?.(); }
