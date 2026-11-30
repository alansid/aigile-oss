// 長快取：靜態檔的內容版本＝Cloudflare 靜態檔的 ETag（內容雜湊），每個 isolate 只讀一次；網頁裡的網址帶上它。
// 讀不到 ETag 時用這個 isolate 自己的隨機版本號：只是多下載一次，不會拿到舊檔
export const ASSET_FILES = ['/app.js', '/tour.js', '/style.css', '/early.js', '/i18n/i18n.js'];
export const LONG_CACHE = 'public, max-age=31536000, immutable';
// worker.js 在最外層建立它；Workers 不准在全域範圍產生亂數，所以備用版本號等第一次處理請求才產生
export function assetVersioner(fallback) {
  let cached = null;
  return (assets, origin) => (cached ??= Promise.all(ASSET_FILES.map(async f => {
    fallback ??= crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    try {
      const r = await assets.fetch(new Request(origin + f));
      r.body?.cancel();
      const v = (r.headers.get('etag') || '').replace(/^W\//, '').replace(/[^\w-]/g, '').slice(0, 20);
      return [f, r.ok && v.length >= 4 ? v : fallback];
    } catch { return [f, fallback]; }
  })).then(Object.fromEntries));
}
// 這幾個檔經過 Worker（wrangler.toml 的 run_worker_first）：網址的 ?v= 等於目前版本才快取一年；
// 沒帶版本、或帶的是舊版本（部署前的網頁）一律 no-cache，每次問（沒變回 304）。條件請求（If-None-Match）照原樣交給靜態檔；
// 目前版本回 304 也要帶一年（304 的標頭會更新瀏覽器存著的那份，回 no-cache 會把長快取改掉）
export async function assetResponse(assets, request, versions, extraHeaders = {}) {
  const url = new URL(request.url);
  const res = await assets.fetch(request);
  const h = new Headers(res.headers);
  const v = url.searchParams.get('v');
  h.set('cache-control', (res.ok || res.status === 304) && v && v === versions[url.pathname] ? LONG_CACHE : 'no-cache');
  for (const [k, val] of Object.entries(extraHeaders)) h.set(k, val);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}
