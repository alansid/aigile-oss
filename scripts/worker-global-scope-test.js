// Cloudflare Workers 不准在全域範圍（載入 worker.js 時、還沒處理請求前）產生亂數、設計時器、連網路；
// 違反的話上傳時才被擋（code 10021），本機 Node 測試與 wrangler deploy --dry-run 都測不到。
// 這支在 Node 把這幾個動作換成丟錯，再載入 worker.js 與它引用的所有模組，有人在最外層呼叫就失敗。
// .md 當文字、generated/*.json（npm run deploy 才產生）沒有就給空物件，跟 wrangler 打包時一樣。
// 用法：node scripts/worker-global-scope-test.js
import assert from 'node:assert/strict';
import { register } from 'node:module';

const hooks = `
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
export async function resolve(specifier, context, next) {
  try { return await next(specifier, context); }
  catch (e) {
    if (specifier.endsWith('.json') && context.parentURL) return { url: new URL(specifier, context.parentURL).href, shortCircuit: true };
    throw e;
  }
}
export async function load(url, context, next) {
  if (url.startsWith('file:') && (url.endsWith('.md') || url.endsWith('.json'))) {
    const file = fileURLToPath(url);
    const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    const value = url.endsWith('.md') ? JSON.stringify(text ?? '') : (text ?? '{}');
    return { format: 'module', source: 'export default ' + value + ';', shortCircuit: true };
  }
  return next(url, context);
}`;
register('data:text/javascript,' + encodeURIComponent(hooks), import.meta.url);

const banned = [];
const saved = new Map();
const trap = (obj, key, label) => {
  saved.set(label, [obj, key, obj[key]]);
  obj[key] = () => { banned.push(label); throw new Error(`全域範圍不准呼叫 ${label}`); };
};
trap(globalThis.crypto, 'randomUUID', 'crypto.randomUUID');
trap(globalThis.crypto, 'getRandomValues', 'crypto.getRandomValues');
trap(globalThis, 'setTimeout', 'setTimeout');
trap(globalThis, 'setInterval', 'setInterval');
trap(globalThis, 'fetch', 'fetch');

let worker, error;
try { worker = await import('../worker.js'); } catch (e) { error = e; }
for (const [obj, key, orig] of saved.values()) obj[key] = orig;

try {
  assert.equal(error, undefined, '載入 worker.js 不能出錯：' + (error?.stack || ''));
  assert.deepEqual(banned, [], '載入時沒有在全域範圍產生亂數、設計時器或連網路');
  assert.equal(typeof worker.default?.fetch, 'function', 'worker.js 有 fetch 入口');

  // 備用版本號改到處理請求時才產生：讀不到 ETag 時每個檔用同一個隨機版本號
  const { assetVersioner, ASSET_FILES } = await import('../src/asset-versions.js');
  const ver = assetVersioner();
  const v = await ver({ fetch: async () => { throw new Error('讀不到'); } }, 'https://x.test');
  const values = ASSET_FILES.map(f => v[f]);
  assert.ok(/^[0-9a-f]{12}$/.test(values[0]) && values.every(x => x === values[0]), '讀不到 ETag：同一個 isolate 用同一個 12 碼隨機版本號');
  console.log('worker-global-scope-test：全部通過（載入 worker.js 不在全域範圍產生亂數／設計時器／連網路、備用版本號在處理請求時才產生）');
} catch (e) {
  console.error('worker-global-scope-test 失敗：', e);
  process.exit(1);
}
