// React 版的靜態檔：帶雜湊的檔快取一年；Workers 找不到舊檔名時回 404，不能把網頁當程式快取
import assert from 'node:assert';
import { isHashedAsset, hashedAssetResponse, LONG_CACHE } from '../src/asset-versions.js';

assert.ok(isHashedAsset('/assets/index-DOu-Ei_j.js') && isHashedAsset('/assets/index-D3oTWZJM.css'));
for (const p of ['/early.js', '/assets/index.js', '/x/assets/index-DOu-Ei_j.js', '/assets/a-DOu-Ei_j.png']) assert.ok(!isHashedAsset(p), p);

const assets = (status, type) => ({ fetch: async () => new Response(status === 304 ? null : 'body', { status, headers: type ? { 'content-type': type } : {} }) });
const get = (status, type) => hashedAssetResponse(assets(status, type), new Request('https://x/assets/index-DOu-Ei_j.js'), { 'x-safe': '1' });
const ok = await get(200, 'text/javascript');
assert.equal(ok.headers.get('cache-control'), LONG_CACHE);
assert.equal(ok.headers.get('x-safe'), '1');
assert.equal((await get(304)).headers.get('cache-control'), LONG_CACHE);
const gone = await get(200, 'text/html; charset=utf-8');
assert.equal(gone.status, 404);
assert.equal(gone.headers.get('cache-control'), 'no-store');
console.log('web-serving-test：全部通過');
