// 開頁加速
// 1. 長快取（正式站在 Worker、本機在 server.js，規則一樣）：網頁裡的 app.js、tour.js、style.css、early.js、i18n.js 網址帶內容版本（?v=）；?v= 等於目前版本才快取一年，沒帶或舊版本的每次都問（沒變回 304）
// 2. 正式站版本取自靜態檔 ETag（每個 isolate 讀一次）；讀不到就用隨機版本號（多下載一次，不會拿到舊檔）
// 3. early.js（在 <head>）在 app.js 下載時就先發開頁請求（me、專案、成員、團隊、訊息視窗）；app.js 接手用，不重發；手機寬度的訊息視窗網址也一樣
// 4. 不先等 /api/me：AI 的 Token 照樣擋在登入頁；網址帶登入碼時不先發
// 5. 再開一次：靜態檔直接用瀏覽器快取
// 需要 Chrome 或 Edge；找不到就略過畫面部分。用法：node scripts/boot-early-test.js
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { assetVersioner, assetResponse, ASSET_FILES, LONG_CACHE } from '../src/asset-versions.js';
import { startKit, findBrowser, until } from './browser-kit.js';

// 2. ETag → 版本
{
  const calls = [];
  const assets = { fetch: async req => { const p = new URL(req.url).pathname; calls.push(p); if (p === '/tour.js') throw new Error('壞了'); return new Response('x', { headers: p === '/app.js' ? { etag: 'W/"abc123def456"' } : {} }); } };
  const ver = assetVersioner('fallback1');
  const v = await ver(assets, 'https://x.test');
  assert.deepEqual(v, { '/app.js': 'abc123def456', '/tour.js': 'fallback1', '/style.css': 'fallback1', '/early.js': 'fallback1', '/i18n/i18n.js': 'fallback1' });
  await ver(assets, 'https://x.test');
  assert.equal(calls.length, ASSET_FILES.length, '每個 isolate 只讀一次');
  assert.deepEqual(ASSET_FILES, ['/app.js', '/tour.js', '/style.css', '/early.js', '/i18n/i18n.js']);
}
// 1. Worker 路徑：?v= 等於目前版本才快取一年；沒帶、舊版本、檔案不存在都 no-cache；304 照樣傳回；安全標頭照加
{
  const seen = [];
  const assets = { fetch: async req => { seen.push(req.headers.get('if-none-match')); const p = new URL(req.url).pathname; if (p === '/gone.js') return new Response('nf', { status: 404 }); if (req.headers.get('if-none-match') === '"e1"') return new Response(null, { status: 304, headers: { etag: '"e1"' } }); return new Response('body', { headers: { etag: '"e1"', 'content-type': 'text/javascript', 'cache-control': 'public, max-age=0, must-revalidate' } }); } };
  const versions = { '/app.js': 'cur123' };
  const cc = async (u, h = {}, extra) => { const r = await assetResponse(assets, new Request('https://x.test' + u, { headers: h }), versions, extra); return [r.status, r.headers.get('cache-control'), r]; };
  assert.deepEqual((await cc('/app.js?v=cur123')).slice(0, 2), [200, LONG_CACHE], '目前版本快取一年');
  assert.deepEqual((await cc('/app.js')).slice(0, 2), [200, 'no-cache'], '沒帶版本每次問');
  assert.deepEqual((await cc('/app.js?v=old999')).slice(0, 2), [200, 'no-cache'], '舊版本（部署前的網頁）每次問');
  assert.deepEqual((await cc('/gone.js?v=cur123')).slice(0, 2), [404, 'no-cache'], '找不到的檔不快取');
  const [st, , r304] = await cc('/app.js', { 'if-none-match': '"e1"' });
  assert.equal(st, 304, '條件請求照樣回 304');
  assert.deepEqual((await cc('/app.js?v=cur123', { 'if-none-match': '"e1"' })).slice(0, 2), [304, LONG_CACHE], '目前版本的 304 照樣快取一年（不會把瀏覽器存的長快取改掉）');
  assert.deepEqual((await cc('/app.js?v=old999', { 'if-none-match': '"e1"' })).slice(0, 2), [304, 'no-cache'], '舊版本的 304 每次問');
  assert.equal(r304.headers.get('etag'), '"e1"');
  assert.ok(seen.includes('"e1"'), 'If-None-Match 有交給靜態檔');
  assert.equal(await (await cc('/app.js?v=cur123'))[2].text(), 'body', '內容照原樣');
  assert.equal((await cc('/app.js', {}, { 'X-Content-Type-Options': 'nosniff' }))[2].headers.get('x-content-type-options'), 'nosniff', '安全標頭照加');
}

{
  const toml = fs.readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  const rwf = JSON.parse(toml.match(/^run_worker_first = (\[.*\])\r?$/m)[1]);
  assert.ok(rwf.includes('/*') && !rwf.includes('!/*.js') && !rwf.includes('!/*.css'), 'app.js 等 .js、.css 經過 Worker：' + JSON.stringify(rwf));
  assert.ok(rwf.includes('!/*.mjs'), 'AI 下載的 .mjs 腳本照舊直接送');
}
const kit = await startKit('boot-early');
try {
  const liu = (await kit.call(null, '/api/join', 'POST', { name: '林小安', role: 'PO' })).body;
  // 1. 網頁網址帶版本；快取標頭
  const html = await (await fetch(kit.BASE + '/')).text();
  const vers = Object.fromEntries(ASSET_FILES.map(f => [f, (html.match(new RegExp(`"${f.replace('.', '\\.')}\\?v=([\\w-]{4,64})"`)) || [])[1]]));
  for (const f of ASSET_FILES) assert.ok(vers[f], `${f} 帶版本：${html.match(new RegExp(`"${f.replace('.', '\\.')}[^"]*"`))?.[0]}`);
  for (const f of ASSET_FILES) {
    assert.equal((await fetch(`${kit.BASE}${f}?v=${vers[f]}`)).headers.get('cache-control'), 'public, max-age=31536000, immutable', f);
    assert.equal((await fetch(kit.BASE + f)).headers.get('cache-control'), 'no-cache', `${f} 沒帶版本每次都問`);
    assert.equal((await fetch(`${kit.BASE}${f}?v=old999`)).headers.get('cache-control'), 'no-cache', `${f} 舊版本每次都問`);
  }
  assert.equal((await fetch(kit.BASE + '/_headers')).status, 404, '_headers 不對外');
  assert.equal((await fetch(kit.BASE + '/')).headers.get('cache-control'), 'no-cache', '網頁本身不快取');

  if (!findBrowser()) { console.log('boot-early-test：伺服器部分通過；畫面略過（找不到 Chrome／Edge）'); process.exit(0); }
  const { js, login, cdp } = await kit.browser(1280, 900);
  const apiCount = () => js(`(() => { const n = {}; for (const e of performance.getEntriesByType('resource')) { const u = new URL(e.name); if (u.pathname.startsWith('/api/') && e.startTime < performance.getEntriesByName('aigile:shown')[0]?.startTime) { const k = u.pathname + u.search; n[k] = (n[k] || 0) + 1; } } return n; })()`);
  const early = ['/api/me', '/api/projects', '/api/participants', '/api/team-status'];
  // 3. 網路慢一點（app.js 下載要一段時間），開頁請求要在 app.js 下載完之前就發出、而且每支只發一次
  await login(liu.token, '/');
  await cdp('Network.enable');
  await cdp('Network.emulateNetworkConditions', { offline: false, latency: 60, downloadThroughput: 2_000_000, uploadThroughput: 2_000_000 });
  await cdp('Network.clearBrowserCache');
  await cdp('Page.reload');
  await new Promise(r => setTimeout(r, 300));
  await until(() => js("document.querySelector('#app')?.hidden === false && performance.getEntriesByName('aigile:shown').length > 0"), 30000, '慢網路開頁');
  let n = await apiCount();
  for (const p of [...early, '/api/messages?limit=300&span=12&min=20', '/api/cards?status=open&limit=200&offset=0&counts=1']) assert.equal(n[p], 1, `${p} 開頁只發一次：${JSON.stringify(n)}`);
  const t = await js(`(() => { const r = performance.getEntriesByType('resource'), f = p => r.find(e => new URL(e.name).pathname === p); return { appEnd: f('/app.js').responseEnd, me: f('/api/me').startTime }; })()`);
  assert.ok(t.me < t.appEnd, `/api/me 在 app.js 下載完之前就發出：${JSON.stringify(t)}`);
  // 5. 再開一次：三個靜態檔用快取
  await cdp('Page.reload');
  await new Promise(r => setTimeout(r, 300));
  await until(() => js("document.querySelector('#app')?.hidden === false && performance.getEntriesByName('aigile:shown').length > 0"), 30000, '再開一次');
  const cached = await js(`performance.getEntriesByType('resource').filter(e => ${JSON.stringify(ASSET_FILES)}.includes(new URL(e.name).pathname)).map(e => [new URL(e.name).pathname, e.transferSize])`);
  assert.equal(cached.length, ASSET_FILES.length, JSON.stringify(cached));
  assert.ok(cached.every(([, size]) => size === 0), `再開一次靜態檔都用快取（沒有重新下載）：${JSON.stringify(cached)}`);
  await cdp('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

  // 3b. 手機寬度：訊息視窗網址跟 app.js 一樣，不重發
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  await cdp('Page.reload');
  await new Promise(r => setTimeout(r, 300));
  await until(() => js("document.querySelector('#app')?.hidden === false && performance.getEntriesByName('aigile:shown').length > 0"), 20000, '手機開頁');
  n = await apiCount();
  assert.equal(n['/api/messages?limit=10'], 1, `手機訊息視窗只發一次：${JSON.stringify(n)}`);
  assert.ok(!Object.keys(n).some(k => k.startsWith('/api/messages?limit=300')), '手機不會先發桌面版的網址');
  await cdp('Emulation.clearDeviceMetricsOverride');

  // 4. AI 的 Token：照樣擋在登入頁
  const ai = await kit.call(liu.token, '/api/my-ais', 'POST', { name: '測試AI', projects: [(await kit.call(liu.token, '/api/projects')).body.items[0].id], roleKey: 'PG', role: 'PG', duties: 'd', style: 's', autonomy: 'a', mustConfirm: 'm', handoff: 'h' });
  const aiTok = await kit.aiToken(ai.body.participantId);
  await js(`localStorage.setItem('aigile-switch-token', ${JSON.stringify(aiTok)}); location.reload(); true`);
  await until(() => js("document.querySelector('#join')?.hidden === false"), 20000, 'AI Token 擋在登入頁');
  assert.match(await js("document.querySelector('#token-error').textContent"), /這是 AI 的 Token/);
  assert.equal(await js("localStorage.getItem('aigile-switch-token')"), null, 'AI Token 從這台裝置清掉');
  // 網址帶登入碼：不先發（Token 還沒存進這台裝置），照舊登入
  await js(`location.href = '/?login=' + encodeURIComponent(${JSON.stringify(liu.token)}); true`);
  await until(() => js("document.querySelector('#app')?.hidden === false && performance.getEntriesByName('aigile:shown').length > 0"), 20000, '登入碼網址登入');
  assert.equal(await js('!!window.__aigileEarly'), false, '網址帶登入碼時不先發');
  console.log('boot-early-test：全部通過');
} catch (e) {
  console.error('boot-early-test 失敗：', e.stack || e.message);
  process.exitCode = 1;
} finally {
  await kit.stop();
}
