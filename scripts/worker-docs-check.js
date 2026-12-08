// 專案文件區（R2）在 Worker＋Postgres 下的檢查：上傳、下載比對、列表、放知識庫並搜得到、備份下載原檔、改名、刪除。
// 對「已啟動、全新的測試站」跑（本機 wrangler dev 或測試 Worker），不要對正式站跑：它會建帳號、傳檔、刪檔。
//   CHECK_BASE=http://127.0.0.1:8798 CHECK_ADMIN_PASSWORD=… node scripts/worker-docs-check.js
// 本機跑法：wrangler 設定加 [[r2_buckets]] binding = "DOCS"（本機模擬，不用真的 bucket）與 [[hyperdrive]] localConnectionString，
//   先 DATABASE_URL=… node scripts/migrate-pg.js 建表，再 wrangler dev。
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';

const B = process.env.CHECK_BASE;
if (!B) { console.error('要設 CHECK_BASE'); process.exit(2); }
const start = process.env.CHECK_ADMIN_PASSWORD || 'admin';
const next = randomBytes(18).toString('base64url');
let T;
const call = async (p, method = 'GET', body, raw) => {
  const r = await fetch(B + p, { method, signal: AbortSignal.timeout(60000), headers: { 'Content-Type': raw ? 'application/octet-stream' : 'application/json', ...(T ? { Authorization: 'Bearer ' + T } : {}) }, body: raw ?? (body && JSON.stringify(body)) });
  const bytes = Buffer.from(await r.arrayBuffer());
  let json; try { json = JSON.parse(bytes); } catch {}
  return { status: r.status, body: json, bytes };
};
const ok = (r, status, label) => { assert.equal(r.status, status, `${label}：${r.status} ${JSON.stringify(r.body?.error)}`); console.log('✓', label); return r.body; };
const sha = b => createHash('sha256').update(b).digest('hex');

await call('/api/health');
T = ok(await call('/api/auth/password', 'POST', { username: 'admin', password: start }), 200, '管理員登入').token;
T = ok(await call('/api/me/password', 'PUT', { username: 'docscheck', newPassword: next, newPasswordAgain: next, currentPassword: start }), 200, '改帳密').token || T;
let project = ok(await call('/api/projects'), 200, '讀專案').items?.[0]?.id;
if (!project) project = ok(await call('/api/projects', 'POST', { name: '文件檢查' }), 201, '建專案').id;
const base = `/api/projects/${encodeURIComponent(project)}/docs`;

const marker = 'hyperdrivecheck' + randomBytes(4).toString('hex');
const text = Buffer.from(`# 檢查文件\n\n關鍵字 ${marker}。\n` + '中文內容。\n'.repeat(200));
const big = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), randomBytes(8 * 1024 * 1024)]);
const md = ok(await call(`${base}?name=check.md&declared=true&kb=1&curate=0`, 'POST', null, text), 201, '上傳 md 並放知識庫');
const png = ok(await call(`${base}?name=big.png&declared=true`, 'POST', null, big), 201, '上傳 8 MB 圖檔');
const idOf = d => d.docId ?? d.doc?.docId ?? d.id;
const list = ok(await call(base), 200, '文件列表');
assert.ok(JSON.stringify(list).includes(idOf(md)) && JSON.stringify(list).includes(idOf(png)), '列表有兩份');

for (const [d, original, label] of [[md, text, 'md'], [png, big, '8 MB 圖檔']]) {
  const got = await call(`${base}/${idOf(d)}`); // 這個端點回的是檔案本體
  assert.equal(got.status, 200, `下載 ${label}：${got.status}`);
  assert.equal(sha(got.bytes), sha(original), `${label} 內容一樣`);
  console.log('✓', `下載 ${label} 雜湊相同`);
  const backup = await call(`/api/admin/backup/doc?id=${idOf(d)}`);
  assert.equal(backup.status, 200, `備份取原檔 ${label}：${backup.status}`);
  assert.equal(sha(backup.bytes), sha(original), `備份原檔 ${label} 一樣`);
  console.log('✓', `備份取得 ${label} 原檔`);
}
const found = ok(await call(`/api/projects/${encodeURIComponent(project)}/kb/search?q=${marker}`), 200, '知識庫搜尋');
assert.ok(JSON.stringify(found).includes(marker) || JSON.stringify(found).includes(idOf(md)), '搜得到');
console.log('✓ 搜得到上傳的內容');
ok(await call(`${base}/${idOf(png)}`, 'PATCH', { name: 'renamed.png' }), 200, '改名');
ok(await call(`${base}/${idOf(png)}`, 'DELETE'), 200, '刪除圖檔');
ok(await call(`${base}/${idOf(md)}`, 'DELETE'), 200, '刪除 md');
console.log('worker-docs-check：全部通過');
