// 看板篩選複選：一列四個下拉（負責人、狀態、類型可勾多個，時間單選）；同欄是或、不同欄是且；勾了馬上套用、清單不收；
// 按外面只收清單；全選、清除、打字找；已套用每欄一個小標籤；重新整理還在、每個專案各記各的；沒選的狀態欄收成窄條、點了加回；清單只列勾到的狀態
// 用法：node scripts/board-filter-ui-test.js（截圖：AIGILE_SHOTS=資料夾）
import './test-home.mjs';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { startKit, findBrowser, until, sleep } from './browser-kit.js';

if (!findBrowser()) { console.log('board-filter-ui-test：略過（找不到 Chrome／Edge）'); process.exit(0); }
const kit = await startKit('board-filter');
try {
  const { call, sql, BASE } = kit;
  const ok = async (token, route, method, body) => { const r = await call(token, route, method, body); assert.ok(r.status < 300, route + '：' + r.status + ' ' + (r.body?.error?.message || '')); return r.body; };
  const owner = await ok(null, '/api/join', 'POST', { name: '王小明', role: 'PO' }), me = owner.participant.participantId;
  const mk = async name => { const r = await ok(owner.token, '/api/my-ais', 'POST', { projects: ['預設專案'], roleKey: 'PG', role: '程式開發', name, duties: 't', style: 't', autonomy: 't', mustConfirm: 't', handoff: 't' }); return { id: r.participantId, token: await kit.aiToken(r.participantId) }; };
  const a = await mk('小程'), b = await mk('小測');
  let n = 0;
  const card = async (title, status, ownerId, type = '工作', old = 0) => {
    const r = await ok(owner.token, '/api/cards', 'POST', { project: '預設專案', title, type: type === '決策' ? '工作' : type, requestId: 'bf-' + (++n) });
    sql('UPDATE cards SET status = ?, owner_id = ?, type = ? WHERE title = ?', status, ownerId, type, title);
    if (old) { const at = new Date(Date.now() - old * 86400_000).toISOString(); sql('UPDATE cards SET updated_at = ?, created_at = ? WHERE title = ?', at, at, title); sql('DELETE FROM card_log WHERE card_seq = (SELECT seq FROM cards WHERE title = ?)', title); }
    return r.cardId;
  };
  await card('甲：小程進行', '進行中', a.id); await card('乙：小測進行', '進行中', b.id); await card('丙：小程受阻', '受阻', a.id, '阻塞');
  await card('丁：我待處理', '待處理', me); await card('戊：沒人', '待處理', null); await card('己：很久沒動', '進行中', a.id, '工作', 9);

  const { js, login, cdp } = await kit.browser(1280, 900);
  const J = async code => JSON.parse(await js(`JSON.stringify(${code})`));
  const shots = process.env.AIGILE_SHOTS;
  const shot = async name => { if (!shots) return; fs.mkdirSync(shots, { recursive: true }); await sleep(300); fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); };
  const click = async expr => {
    await until(() => js(`!!(${expr})`), 5000, expr);
    const p = await J(`(() => { const x = ${expr}; x.scrollIntoView({ block: 'nearest', inline: 'nearest' }); const r = x.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
    await sleep(150);
  };
  const tiles = () => J("[...document.querySelectorAll('.ctile-title, .crow-title')].map(e => e.textContent.trim().slice(-7).replace(/^.*(?=.：)/, '')).map(t => t[0]).sort()").then(x => x.join(''));
  const dd = async col => { if (await js(`document.querySelector('.wf-pop[data-wf-pop="${col}"]').hidden`)) await click(`document.querySelector('[data-wf-open="${col}"]')`); };
  const tick = async (col, v) => { await dd(col); await click(opt(col, v)); };
  const btnTx = col => js(`document.querySelector('[data-wf-open="${col}"] span').textContent`);
  const popOpen = () => J("[...document.querySelectorAll('.wf-pop')].filter(p => !p.hidden).map(p => p.dataset.wfPop)");
  const opt = (col, v) => `document.querySelector('#work-flt-drawer [data-wf="${col}"][value="${v}"]')`;
  const num = (col, v) => js(`${opt(col, v)}.closest('.wf-opt').querySelector('.wf-n').textContent`);
  const openPanel = async () => { await click("document.querySelector('#tb-page [data-tb-filter]')"); await until(() => js("document.querySelector('#work-flt-drawer')?.hidden === false"), 5000, '面板'); };
  const isOpen = () => js("document.querySelector('#work-flt-drawer').hidden === false");
  const label = () => js("document.querySelector('#tb-page [data-tb-filter]').textContent.trim()");
  await login(owner.token, '/p/main/work');
  await until(() => js("!!document.querySelector('[data-view=\"B\"]')"), 10000, '看板');
  await js("document.querySelector('[data-view=\"B\"]').click(); true");
  await until(() => js("document.querySelectorAll('.ctile').length === 6"), 8000, '六張卡');
  assert.match(await label(), /^篩選 ▾/);
  await openPanel();
  assert.deepEqual([await btnTx('owner'), await btnTx('status'), await btnTx('type'), await btnTx('time')], ['負責人', '狀態', '類型', '時間']);
  const rowTops = await J("[...document.querySelectorAll('#work-flt-drawer .wf-btn')].map(e => [Math.round(e.getBoundingClientRect().top), Math.round(e.getBoundingClientRect().height)])");
  assert.equal(new Set(rowTops.map(String)).size, 1, '四顆同一列同高 ' + rowTops);
  assert.deepEqual(await popOpen(), []);
  await dd('owner'); assert.deepEqual(await popOpen(), ['owner']);
  assert.equal(await num('owner', a.id), '3'); assert.equal(await num('owner', 'none'), '1');
  assert.equal(await num('owner', me), '1', '不在專案名單但手上有卡的人也列');
  assert.deepEqual(await J("[...document.querySelectorAll('.wf-grp > b')].map(b => b.textContent)"), ['人', 'AI']);
  assert.match(await js(`${opt('owner', a.id)}.closest('.wf-opt').textContent`), /程式開發/, 'AI 後面寫角色');
  assert.ok(await js("[...document.querySelectorAll('.wf-opt')].filter(x => x.getClientRects().length).every(x => x.getBoundingClientRect().height <= 36)"), '每一項一行');
  assert.ok(await js("document.querySelector('#work-flt-drawer').getBoundingClientRect().height <= 60"), '只有一列，不佔畫面');
  // 同欄是或
  await click(opt('owner', a.id)); assert.match(await btnTx('owner'), /^負責人：小程/); await click(opt('owner', b.id)); assert.equal(await btnTx('owner'), '負責人 · 2');
  assert.deepEqual(await popOpen(), ['owner'], '勾了清單不收');
  await shot('1280-1負責人下拉');
  assert.equal(await tiles(), '丙乙己甲'.split('').sort().join(''));
  // 不同欄是且；張數跟著算
  await tick('status', '進行中'); assert.deepEqual(await popOpen(), ['status'], '一次只開一個');
  assert.equal(await tiles(), '乙己甲'.split('').sort().join(''));
  assert.equal(await num('status', '受阻'), '1', '卡住欄還看得到有幾張可勾'); assert.equal(await num('owner', a.id), '2');
  assert.match(await label(), /^篩選 · 3 /);
  // 沒選的狀態收成窄條
  const strips = () => J("[...document.querySelectorAll('.bcol-strip')].map(e => [e.dataset.wfAdd, Math.round(e.getBoundingClientRect().width)])");
  assert.deepEqual(await strips(), [['待處理', 52], ['受阻', 52], ['待確認', 52], ['已完成', 52]]);
  await shot('1280-2狀態下拉');
  // 找成員
  await dd('owner');
  await js("(() => { const q = document.querySelector('[data-wf-find]'); q.value = '小測'; q.dispatchEvent(new Event('input', { bubbles: true })); })()");
  assert.deepEqual(await J("[...document.querySelectorAll('.wf-list .wf-opt')].filter(x => x.getClientRects().length).map(x => x.querySelector('.wf-tx').textContent.trim().slice(0, 2))"), ['小測']);
  await js("(() => { const q = document.querySelector('[data-wf-find]'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); })()");
  // 按外面只收清單；Esc 也收；收起那一列後看已套用
  await click("document.querySelector('#topbar-title')");
  assert.deepEqual(await popOpen(), []); assert.ok(await isOpen(), '那一列照舊開著');
  await dd('type'); await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); assert.deepEqual(await popOpen(), []); assert.ok(await isOpen());
  await click("document.querySelector('#tb-page [data-tb-filter]')");
  const chips = () => J("[...document.querySelectorAll('#work-flt-applied .flt-chip')].map(e => e.textContent.replace('×', '').trim())");
  let c = await chips();
  assert.equal(c.length, 2); assert.match(c[0], /^負責人：小程.*、小測/); assert.equal(c[1], '狀態：進行中');
  await shot('1280-3收起已套用');
  // 點窄條加回
  await click("document.querySelector('.bcol-strip[data-wf-add=\"受阻\"]')");
  assert.equal(await tiles(), '丙乙己甲'.split('').sort().join('')); assert.equal((await strips()).length, 3);
  // 重新整理還在
  await cdp('Page.navigate', { url: BASE + '/p/main/work' });
  await until(() => js("document.readyState === 'complete' && document.querySelectorAll('.ctile').length === 4"), 15000, '重新整理還在');
  // 別的專案各記各的
  await login(owner.token, '/p/second/work').catch(() => {});
  await until(() => js("!!document.querySelector('#tb-page [data-tb-filter]')"), 10000, '別的專案');
  assert.match(await label(), /^篩選 ▾/, '別的專案沒帶過去：' + await js('location.pathname'));
  await cdp('Page.navigate', { url: BASE + '/p/main/work' });
  await until(() => js("document.readyState === 'complete' && document.querySelectorAll('.ctile').length === 4"), 15000, '回來還在');
  // 標籤 ✕ 拿掉一欄；清單只列勾到的狀態
  await click("document.querySelector('#work-flt-applied [data-flt-rm=\"owner\"]')");
  assert.equal((await chips()).length, 1);
  await js("document.querySelector('[data-view=\"A\"]').click(); true");
  await until(async () => (await tiles()) === '丙乙己甲'.split('').sort().join(''), 5000, '清單只列進行中、受阻');
  // 沒有負責人、類型、時間
  await openPanel();
  await click("document.querySelector('#work-flt-drawer [data-flt-clear]')");
  assert.equal(await tiles(), '丁丙乙己戊甲'.split('').sort().join('')); assert.ok(await isOpen());
  await tick('owner', 'none'); assert.equal(await tiles(), '戊');
  // 全選、清除（打字找時只選看得到的）
  await click("document.querySelector('[data-wf-all=\"owner\"]')"); assert.equal(await tiles(), '丁丙乙己戊甲'.split('').sort().join(''));
  await click("document.querySelector('[data-wf-none=\"owner\"]')"); assert.equal(await btnTx('owner'), '負責人');
  await js("(() => { const q = document.querySelector('[data-wf-find]'); q.value = '小測'; q.dispatchEvent(new Event('input', { bubbles: true })); })()");
  await click("document.querySelector('[data-wf-all=\"owner\"]')"); assert.equal(await tiles(), '乙');
  await click("document.querySelector('[data-wf-none=\"owner\"]')");
  await dd('type');
  assert.deepEqual(await J("[...document.querySelectorAll('#work-flt-drawer [data-wf=\"type\"]')].map(x => x.value)"), ['工作', '決策'], '類型只有工作、決策');
  assert.equal(await num('type', '工作'), '6', '舊的阻塞卡算工作');
  await tick('type', '決策'); assert.equal(await tiles(), '');
  await click(opt('type', '工作')); assert.equal(await tiles(), '丁丙乙己戊甲'.split('').sort().join(''));
  await click(opt('type', '工作')); await click(opt('type', '決策'));
  await tick('time', 'stale3d'); assert.equal(await tiles(), '己', '超過 3 天沒動'); assert.deepEqual(await popOpen(), [], '單選選完就收');
  await tick('time', 'custom'); assert.ok(await js("!!document.querySelector('.wf-pop[data-wf-pop=\"time\"]:not([hidden]) [data-flt-m-from]')"), '自訂日期出兩格');
  await tick('time', 'today'); assert.equal(await tiles(), '丁丙乙戊甲'.split('').sort().join(''), '今天有動');
  assert.match(await label(), /^篩選 · 1 /);
  await tick('time', ''); assert.match(await label(), /^篩選 ▴/);
  await click("document.querySelector('#tb-page [data-tb-filter]')"); assert.equal(await isOpen(), false, '收起');
  assert.ok(!(await js('document.documentElement.scrollWidth > innerWidth + 1')));
  // 手機沒弄壞
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 800, deviceScaleFactor: 1, mobile: true });
  await cdp('Page.navigate', { url: BASE + '/p/main/work' });
  await until(() => js("!!document.querySelector('.m-flt-btn[data-flt-toggle]')"), 10000, '375');
  await js("document.querySelector('#page-work .m-flt-btn[data-flt-toggle]').click(); true");
  await until(() => js("document.querySelector('#work-flt-drawer').hidden === false"), 5000, '375 打開');
  await js(`${opt('status', '受阻')}.click(); true`);
  assert.ok(await isOpen() && !(await js('document.documentElement.scrollWidth > innerWidth + 1')), '375 不橫向捲動');
  console.log('board-filter-ui-test：全部通過');
} catch (e) {
  console.error('board-filter-ui-test 失敗：', e.message, (e.stack || '').match(/board-filter-ui-test\.js:\d+/g)?.join(' ') || '');
  process.exitCode = 1;
} finally {
  await kit.stop();
}
