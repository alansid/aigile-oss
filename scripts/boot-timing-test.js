// 開頁計時：量正式站開頁每一步花多久，再決定怎麼加速
// 1. 每支 API 回 Server-Timing：proj 載專案、auth 驗身分、route 這支 API、json 組回應、total；錯誤回應也有；只有階段名稱與毫秒，不帶 Token
// 2. /api/projects 另外分段（settings 設定類同時讀、people 成員、views 專案列表），看得出慢在哪一步
// 3. 開頁每一步記成具名的 performance.mark（aigile:app-js、aigile:start…，Performance 面板看得到）
// 4. 網頁 F12 輸入 aigileTiming() 出計時表：HTML、靜態檔、「HTML → app.js 開始執行」、等英文字典、等 /api/me、專案與成員、訊息、畫第一頁、各 API（附伺服器分段）
// 需要 Chrome 或 Edge；找不到就略過畫面部分。用法：node scripts/boot-timing-test.js
import assert from 'node:assert/strict';
import { serverTiming } from '../src/core.js';
import { startKit, findBrowser, until } from './browser-kit.js';

// 計時本身：名稱只留英數與 -，最後一段是 total
let clock = 0;
const t = serverTiming(() => clock);
clock = 5; t.mark('auth');
clock = 12.34; t.mark('a b;dur=9, x');
clock = 20; assert.equal(t.header(), 'auth;dur=5.0, abdur9x;dur=7.3, total;dur=20.0');

const kit = await startKit('boot-timing');
try {
  const liu = (await kit.call(null, '/api/join', 'POST', { name: '林小安', role: 'PO' })).body;
  const get = async (path, token = liu.token) => { const r = await fetch(kit.BASE + path, { headers: token ? { Authorization: 'Bearer ' + token } : {} }); await r.arrayBuffer(); return { status: r.status, st: r.headers.get('server-timing') || '' }; };
  const names = st => st.split(', ').map(x => x.split(';')[0]);

  let r = await get('/api/me');
  assert.equal(r.status, 200);
  assert.deepEqual(names(r.st), ['proj', 'auth', 'route', 'json', 'total'], r.st);
  assert.match(r.st, /^(\w+;dur=\d+\.\d, )+total;dur=\d+\.\d$/);
  assert.ok(!r.st.includes(liu.token), 'Server-Timing 不帶 Token');
  r = await get('/api/projects');
  assert.deepEqual(names(r.st), ['proj', 'auth', 'settings', 'people', 'views', 'route', 'json', 'total'], r.st);
  r = await get('/api/group', null);
  assert.ok(names(r.st).includes('total'), '不用登入的 API 也有：' + r.st);
  r = await get('/api/me', 'bad-token');
  assert.equal(r.status, 401);
  assert.ok(names(r.st).includes('total'), '錯誤回應也有：' + r.st);
  r = await get('/api/no-such-api');
  assert.equal(r.status, 404);
  assert.ok(names(r.st).includes('total'), '找不到的 API 也有：' + r.st);

  if (!findBrowser()) { console.log('boot-timing-test：API 部分通過；畫面略過（找不到 Chrome／Edge）'); process.exit(0); }
  const { js, login } = await kit.browser(1280, 900);
  await login(liu.token, '/');
  await until(() => js("!document.querySelector('#app').hidden"), 20000, '開頁');
  await until(() => js("performance.getEntriesByType('resource').some(e => e.name.includes('/api/team-status') && e.responseEnd > 0)"), 10000, '背景請求回來');
  const rows = await js('aigileTiming()');
  const step = s => rows.find(r => r.步驟 === s);
  for (const s of ['HTML', 'app.js', 'HTML → app.js 開始執行', 'app.js 執行到開頁程式', '等英文字典', '等 /api/me', '專案與成員', '外框出現', '訊息', '畫第一頁', '畫面出現（全部）'])
    assert.ok(step(s), `計時表有「${s}」：${rows.map(r => r.步驟).join('、')}`);
  for (const s of ['HTML → app.js 開始執行', '等 /api/me', '畫面出現（全部）']) assert.equal(typeof step(s).花費, 'number', `${s} 有數字`);
  const me = step('/api/me');
  assert.ok(me && /proj \d+ · auth \d+ · route \d+ · json \d+ · total \d+/.test(me.備註), '/api/me 附伺服器分段：' + JSON.stringify(me));
  assert.ok(rows.every(r => !String(r.步驟).includes('?') || r.步驟.endsWith('?…')), '不列查詢參數');
  assert.ok(!JSON.stringify(rows).includes(liu.token), '計時表不帶 Token');
  // F12 Performance 面板看得到的具名標記，順序照開頁步驟
  const marks = await js("performance.getEntriesByType('mark').filter(m => m.name.startsWith('aigile:')).map(m => [m.name, m.startTime])");
  assert.deepEqual(marks.map(m => m[0]), ['app-js', 'start', 'i18n', 'me', 'projects', 'shell', 'messages', 'shown'].map(n => 'aigile:' + n), JSON.stringify(marks));
  assert.ok(marks.every((m, i) => !i || m[1] >= marks[i - 1][1]), '標記時間照順序');
  console.log('boot-timing-test：全部通過');
} catch (e) {
  console.error('boot-timing-test 失敗：', e.stack || e.message);
  process.exitCode = 1;
} finally {
  await kit.stop();
}
