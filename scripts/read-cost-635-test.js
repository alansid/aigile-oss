// 讀取成本（PLAT-635 第 2、3 點）：沒有要人同意的流程不查請示；已封存總數 5 分鐘快取，封存或重開時清掉。
// 用法：node scripts/read-cost-635-test.js
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createApp } from '../src/core.js';
import { openTestDb } from './test-db.js';
import { dbStorage } from '../src/storage-db.js';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aigile-rc635-'));
const raw = await openTestDb(path.join(dataDir, 'switch.db'));
let seen = [];
const db = new Proxy(raw, { get(t, k) { const v = t[k]; if (typeof v !== 'function') return v; return (...a) => { if (['all', 'get', 'run'].includes(k)) seen.push(String(a[0])); return v.apply(t, a); }; } });
const app = createApp({ db, storage: dbStorage(raw), docText: '', config: { openJoin: '1', rateLimitPerMin: '100000', teamCacheMs: '0', archiveEveryMs: '0' } });
const BASE = 'http://localhost', pj = '預設專案', P = encodeURIComponent(pj);
const call = async (token, p, method = 'GET', body) => {
  const r = await app(new Request(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined }), BASE);
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const countOf = re => seen.filter(s => re.test(s)).length;
const ASK_SQL = /\[需確認\]/; // 找請示的兩條查詢
let n = 0;
try {
  const owner = (await call(null, '/api/join', 'POST', { name: '管理員', role: 'PO' })).body;
  const base = { dependsOn: [], skipWhen: 'never', approval: { required: false, count: 1, allowAuthor: false, eligibleIds: [] } };
  const flow = (id, steps) => ({ id, name: id, cardTypes: ['工作'], isDefault: true, emergency: false, steps });
  const dev = { ...base, id: 'dev', name: '開發', action: 'develop', assignee: { kind: 'role', id: 'PG' }, completion: 'manual' };
  const push = { ...base, id: 'push', name: 'push main', action: 'pushMain', assignee: { kind: 'role', id: 'PG' }, completion: 'manual', dependsOn: ['dev'], approval: { ...base.approval, required: true, count: 1, allowAuthor: true, eligibleIds: [owner.participant.participantId] } };
  let rev = 0;
  const setFlow = async steps => {
    const r = await call(owner.token, `/api/projects/${P}/workflow`, 'PUT', { mode: 'configured', baseRevision: rev, flows: [flow('main', steps)], repositories: [] });
    assert.equal(r.status, 200, JSON.stringify(r.body)); rev = r.body.revision ?? rev + 1;
  };
  const card = async title => (await call(owner.token, '/api/cards', 'POST', { project: pj, title, type: '工作', reason: 'x', requestId: 'rc635_' + (++n) })).body.cardId;
  const open = async id => { seen = []; const r = await call(owner.token, `/api/cards/${encodeURIComponent(id)}`); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };

  // 第 2 點：流程沒有要同意的步驟 → 不查請示；有 → 照查
  await setFlow([dev, { ...base, id: 'rv', name: '審查', action: 'custom', assignee: { kind: 'role', id: 'UX' }, completion: 'manual', dependsOn: ['dev'] }]);
  const c1 = await card('沒有要同意的流程');
  const plain = await open(c1);
  assert.ok(plain.workflow?.steps?.length, '流程進度照常出來');
  assert.equal(countOf(ASK_SQL), 0, `沒有要同意的步驟不該查請示：${seen.filter(s => ASK_SQL.test(s)).length}`);
  await setFlow([dev, push]);
  const c2 = await card('有要同意的流程');
  await open(c2);
  assert.ok(countOf(ASK_SQL) >= 2, '有要同意的步驟：照樣查請示');

  // 第 3 點：已封存總數快取
  const arch = async () => { seen = []; const r = await call(owner.token, '/api/cards?counts=1'); assert.equal(r.status, 200); return { n: r.body.counts.archived, queries: countOf(/COUNT\(\*\) AS n FROM cards WHERE status = '已封存'/) }; };
  const first = await arch();
  assert.equal(first.n, 0); assert.equal(first.queries, 1);
  const c3 = await card('要封存的卡');
  await raw.run("UPDATE cards SET status = '已封存' WHERE title = '要封存的卡'"); // 繞過 API：快取不知道
  const second = await arch();
  assert.equal(second.queries, 0, '5 分鐘內不重數');
  assert.equal(second.n, 0, '快取內的舊數字');
  await raw.run("UPDATE cards SET status = '已完成' WHERE title = '要封存的卡'");
  const r = await call(owner.token, `/api/cards/${encodeURIComponent(c3)}`, 'PATCH', { status: '已封存' }); // 經 API 封存：清快取
  assert.ok([200, 409].includes(r.status), JSON.stringify(r.body));
  if (r.status === 200) { const third = await arch(); assert.equal(third.n, 1, '封存後數字立刻對'); assert.equal(third.queries, 1); }
  console.log('read-cost-635-test: ok');
} finally { await raw.close?.(); fs.rmSync(dataDir, { recursive: true, force: true }); }
process.exit(0);
