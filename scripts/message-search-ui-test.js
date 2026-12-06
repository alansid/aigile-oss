// 畫面測試（真的瀏覽器）：訊息頁篩選＋搜尋合一
// 1. 電腦：上方一排「全部／給我的／與我相關」＋搜尋框＋「篩選」；訊息頁不放右上 🔍（別頁照舊有）
// 2. 搜尋框只搜這個專案的訊息、跟篩選一起作用；結果上方「找到 N 則」＋「改搜全站（卡片、成員）›」
// 3. 選了的條件變成小標籤：✕ 拿掉、「全部清除」
// 4. 手機 375：搜尋框一整列，下面「篩選 · N」和小標籤；篩選從下方滑出；沒有橫向捲動
// 5. 團隊頁狀態小標籤選中時是實心＋✓（不是只多一圈框）
// 用法：node scripts/message-search-ui-test.js（設 MSG_SEARCH_SHOTS=資料夾 可另存截圖）
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { startKit, findBrowser, until, sleep } from './browser-kit.js';

if (!findBrowser()) { console.log('message-search-ui-test：略過（找不到 Chrome／Edge）'); process.exit(0); }

const SHOTS = process.env.MSG_SEARCH_SHOTS ? path.resolve(process.env.MSG_SEARCH_SHOTS) : '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const kit = await startKit('msg-search');
try {
  const { call } = kit;
  const PJ = '預設專案';
  const liu = (await call(null, '/api/join', 'POST', { name: '林小安', role: 'PO' })).body;
  const ai = (await call(liu.token, '/api/my-ais', 'POST', { name: 'Worker-1', projects: [PJ], roleKey: 'PG', role: 'PG', duties: 'x', style: 'x', autonomy: 'x', mustConfirm: 'x', handoff: 'x' })).body;
  const aiTok = kit.aiToken(ai.participantId);
  // 團隊頁要有狀態小標籤：給 AI 一張進行中的卡（在做）
  const card = await call(liu.token, '/api/cards', 'POST', { requestId: 'q-busy', project: PJ, type: '工作', status: '進行中', title: '搜尋列', ownerId: ai.participantId });
  assert.ok(card.status < 300, JSON.stringify(card.body));
  const post = (tok, id, text) => call(tok, '/api/messages', 'POST', { project: PJ, requestId: id, text }).then(r => assert.ok(r.status < 300, JSON.stringify(r.body)));
  await post(liu.token, 'q1', '大家好，今天先收工');
  await post(aiTok, 'q2', '[進度] 搜尋框 alpha 做到一半');
  await post(aiTok, 'q3', '[完成] alpha 第二段好了');
  await post(aiTok, 'q4', '[完成] beta 也好了');

  const { js, login, cdp } = await kit.browser(1280, 860);
  const size = (w, h) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 });
  const shot = async name => { if (!SHOTS) return; await sleep(200); fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); };
  const hscroll = () => js('document.documentElement.scrollWidth > document.documentElement.clientWidth + 1');
  const shown = sel => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && !e.hidden && getComputedStyle(e).display !== 'none' && e.getClientRects().length > 0; })()`);
  // 列出幾則看分隔線上的「· N 則」（連續的進度訊息會收成一列，不能數 .msg）
  const hits = () => js("(() => { const d = document.querySelector('#messages .win-divider'); const m = d && d.textContent.match(/(\\d+)\\s*(則|messages?)\\s*$/); return m ? Number(m[1]) : -1; })()");
  const type = (sel, v) => js(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); i.focus(); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); i.blur(); return true; })()`);
  const pickTag = v => js(`(() => { const s = document.querySelector('#msg-flt-drawer [data-flt-tag]'); s.value = ${JSON.stringify(v)}; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  const qRes = () => js("(() => { const r = document.querySelector('#msg-q-res'); return r.hidden ? null : r.textContent.trim(); })()");
  const applied = () => js("(() => { const a = document.querySelector('#msg-flt-applied'); return a.hidden ? null : { chips: [...a.querySelectorAll('.flt-chip')].map(c => c.textContent.replace('×', '').trim()), clear: a.querySelector('[data-flt-clear]')?.textContent.trim() }; })()");

  // ---------- 1. 電腦 1280 ----------
  await login(liu.token, '/p/main/messages');
  await until(async () => (await hits()) >= 4, 15000, '訊息頁四則（加上開卡的紀錄）');
  const ALL = await hits();
  const row = await js(`(() => {
    const host = document.querySelector('#tb-page'), r = e => e.getBoundingClientRect();
    const seg = host.querySelector('.seg-scope'), q = host.querySelector('.tb-msg-q'), f = host.querySelector('[data-tb-filter]');
    return { has: !!(seg && q && f), order: seg && q && f ? r(q).right <= r(seg).left && r(seg).right <= r(f).left : false,
      sameRow: seg && q && f ? Math.abs((r(seg).top + r(seg).bottom) / 2 - (r(q).top + r(q).bottom) / 2) <= 2 && Math.abs((r(q).top + r(q).bottom) / 2 - (r(f).top + r(f).bottom) / 2) <= 2 : false,
      ph: q?.placeholder, qw: q ? Math.round(r(q).width) : 0 };
  })()`);
  assert.deepEqual([row.has, row.order, row.sameRow], [true, true, true], '搜尋框＋分段＋篩選同一排、由左到右：' + JSON.stringify(row));
  assert.equal(row.ph, '搜尋這個專案的訊息');
  assert.ok(row.qw >= 200, '搜尋框夠寬：' + row.qw);
  assert.equal(await shown('.topbar .tb-search'), false, '訊息頁不放右上 🔍');

  await type('#tb-page .tb-msg-q', 'alpha');
  await until(async () => (await hits()) === 2, 5000, '搜 alpha 剩兩則');
  assert.match(await qRes(), /^找到 2 則\s*改搜全站（卡片、成員）›$/, '結果列');
  await shot('1-電腦1280-搜尋');
  // 跟篩選一起作用
  await js("document.querySelector('#tb-page [data-tb-filter]').click(); true");
  await until(() => shown('#msg-flt-drawer'), 5000, '展開篩選');
  await pickTag('完成');
  await until(async () => (await hits()) === 1, 5000, 'alpha＋完成剩一則');
  assert.match(await qRes(), /^找到 1 則/);
  await js("document.querySelector('#msg-flt-drawer [data-flt-hide]').click(); true");
  await until(async () => !!(await applied()), 5000, '收起後出現小標籤');
  assert.deepEqual(await applied(), { chips: ['類型：完成'], clear: '全部清除' }, '小標籤＋全部清除');
  assert.match(await js("document.querySelector('#tb-page [data-tb-filter]').textContent"), /篩選 · 1/);
  await shot('2-電腦1280-搜尋加篩選');
  // ✕ 拿掉一個條件；搜尋字留著
  await js("document.querySelector('#msg-flt-applied [data-flt-rm=\"tag\"]').click(); true");
  await until(async () => (await hits()) === 2, 5000, '拿掉類型回兩則');
  assert.equal(await applied(), null, '沒有條件就不顯示小標籤');
  // 全部清除
  await js("document.querySelector('#tb-page [data-tb-filter]').click(); true");
  await until(() => shown('#msg-flt-drawer'), 5000, '再展開篩選');
  await pickTag('進度');
  await js("document.querySelector('#msg-flt-drawer [data-flt-hide]').click(); true");
  await until(async () => (await applied())?.chips.length === 1, 5000, '小標籤');
  await js("document.querySelector('#msg-flt-applied [data-flt-clear]').click(); true");
  await until(async () => (await applied()) === null && (await hits()) === 2, 5000, '全部清除只清篩選、搜尋字留著');
  // 改搜全站：開原本的搜尋視窗，帶同一個字
  await js("document.querySelector('#msg-q-res [data-msg-q-all]').click(); true");
  await until(() => js("document.querySelector('#modal-root .search-modal-form input')?.value === 'alpha'"), 5000, '改搜全站開搜尋視窗');
  await js("document.querySelector('#modal-root [data-close], #modal-root .modal-close')?.click(); true");
  await js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true");
  await until(() => js("!document.querySelector('#modal-root .search-modal-form')"), 5000, '關掉搜尋視窗');
  // 清空搜尋：回全部，結果列收起
  await type('#tb-page .tb-msg-q', '');
  await until(async () => (await hits()) === ALL && (await qRes()) === null, 5000, '清空搜尋回全部');
  // 別頁右上 🔍 照舊
  await js("document.querySelector('[data-nav=\"work\"]').click(); true");
  await until(() => shown('.topbar .tb-search'), 5000, '別頁有右上 🔍');
  assert.equal(await hscroll(), false);

  // ---------- 2. 團隊頁狀態小標籤選中＝實心＋✓ ----------
  await js("document.querySelector('[data-nav=\"team\"]').click(); true");
  await until(() => js("!!document.querySelector('.project-team [data-team-rank]')"), 8000, '團隊頁狀態小標籤');
  const chip = () => js(`(() => { const b = document.querySelector('.project-team [data-team-rank]'), cs = getComputedStyle(b);
    return { pressed: b.getAttribute('aria-pressed'), bg: cs.backgroundColor, color: cs.color, mark: getComputedStyle(b, '::before').content }; })()`);
  const off = await chip();
  await js("document.querySelector('.project-team [data-team-rank]').click(); true");
  await until(async () => (await chip()).pressed === 'true', 3000, '選中');
  const on = await chip();
  assert.notEqual(on.bg, off.bg, '選中換成實心底色：' + JSON.stringify({ off, on }));
  assert.equal(on.color, 'rgb(255, 255, 255)', '實心底白字');
  assert.equal(on.mark, '"✓"', '選中前面有 ✓');
  assert.notEqual(off.mark, '"✓"');
  await shot('3-電腦1280-團隊狀態選中');
  await js("document.querySelector('.project-team [data-team-rank]').click(); true");

  // ---------- 3. 手機 375 ----------
  await size(375, 812);
  await login(liu.token, '/p/main/messages');
  await until(async () => (await hits()) >= 1, 15000, '手機訊息頁');
  assert.equal(await shown('[data-search-open]'), false, '手機訊息頁也不放 🔍');
  const m = await js(`(() => {
    const bar = document.querySelector('#filter-bar'), q = bar.querySelector('.m-msg-q'), f = document.querySelector('#f-open'), r = e => e.getBoundingClientRect();
    const cs = getComputedStyle(bar), inner = r(bar).width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    return { q: !!q && q.getClientRects().length > 0, full: q ? Math.abs(r(q).width - inner) <= 2 : false, above: q && f ? r(q).bottom <= r(f).top + 1 : false, ph: q?.placeholder };
  })()`);
  assert.deepEqual([m.q, m.full, m.above], [true, true, true], '手機搜尋框一整列、在「篩選」上面：' + JSON.stringify(m));
  await type('#filter-bar .m-msg-q', 'beta');
  await until(async () => (await hits()) === 1, 5000, '手機搜 beta');
  assert.match(await qRes(), /^找到 1 則/);
  assert.equal(await js("document.querySelector('#tb-page .tb-msg-q')?.value ?? 'beta'"), 'beta', '兩個搜尋框同步');
  await js("document.querySelector('#f-open').click(); true");
  await until(() => shown('#msg-flt-drawer'), 5000, '手機展開篩選');
  await sleep(300);
  const sheet = await js(`(() => { const d = document.querySelector('#msg-flt-drawer'), r = d.getBoundingClientRect();
    return { pos: getComputedStyle(d).position, bottom: Math.round(r.bottom), vh: innerHeight, left: Math.round(r.left), w: Math.round(r.width) }; })()`);
  assert.equal(sheet.pos, 'fixed', '篩選從下方滑出：' + JSON.stringify(sheet));
  assert.ok(Math.abs(sheet.bottom - sheet.vh) <= 1 && sheet.left === 0 && sheet.w === 375, '貼齊畫面底部、滿寬：' + JSON.stringify(sheet));
  await shot('4-手機375-篩選從下方');
  await pickTag('完成');
  await js("document.querySelector('#msg-flt-drawer [data-flt-hide]').click(); true");
  await until(async () => (await applied())?.chips.length === 1, 5000, '手機小標籤');
  const mo = await js(`(() => { const f = document.querySelector('#f-open'), a = document.querySelector('#msg-flt-applied'); return { label: f.textContent.trim(), below: a.getBoundingClientRect().top >= f.getBoundingClientRect().bottom - 1 }; })()`);
  assert.match(mo.label, /^篩選 · 1/, '手機「篩選 · N」：' + mo.label);
  assert.equal(mo.below, true, '小標籤在「篩選」下面');
  assert.equal(await hscroll(), false, '手機沒有橫向捲動');
  await shot('5-手機375-搜尋加小標籤');
  await js("document.querySelector('#msg-flt-applied [data-flt-clear]').click(); true");
  await type('#filter-bar .m-msg-q', '');

  // ---------- 4. 英文（有英文字典的版本才跑） ----------
  if (fs.existsSync('public/i18n/en.js')) {
    await size(1280, 860);
    await js('localStorage.setItem("aigile-lang", "en"); true');
    await login(liu.token, '/p/main/messages');
    await until(async () => (await hits()) === ALL, 15000, '英文訊息頁');
    assert.equal(await js("document.querySelector('#tb-page .tb-msg-q').placeholder"), 'Search messages in this project');
    await type('#tb-page .tb-msg-q', 'alpha');
    await until(async () => (await hits()) === 2, 5000, '英文搜尋');
    assert.match(await qRes(), /^2 found\s*Search everywhere \(cards, members\) ›$/, '英文結果列：' + await qRes());
    await js("document.querySelector('#tb-page [data-tb-filter]').click(); true");
    await until(() => shown('#msg-flt-drawer'), 5000, '英文展開篩選');
    // 英文介面選項文字翻成英文，值照樣是中文類型，篩得到
    await pickTag('完成');
    await js("document.querySelector('#msg-flt-drawer [data-flt-hide]').click(); true");
    await until(async () => !!(await applied()), 5000, '英文小標籤');
    assert.equal(await hits(), 1, '英文介面搜尋＋類型「完成」一則');
    assert.deepEqual((await applied()).chips, ['Type: Done']);
    assert.equal((await applied()).clear, 'Clear all');
    assert.equal(await hscroll(), false);
    await shot('6-電腦1280-英文');
    await size(375, 812);
    await login(liu.token, '/p/main/messages');
    await until(() => shown('#filter-bar .m-msg-q'), 15000, '英文手機');
    assert.equal(await hscroll(), false, '英文手機沒有橫向捲動');
    await shot('7-手機375-英文');
  }
  console.log('message-search-ui-test：全部通過');
} finally {
  await kit.stop();
}
