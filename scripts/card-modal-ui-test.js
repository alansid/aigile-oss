// 畫面測試（真的瀏覽器）：卡片詳情改成置中大彈窗
// 1. 1280：置中、寬 min(1120, 畫面−64)、高 畫面−64、背後變暗；左主欄＋右 280px 資訊欄（狀態、負責、專案、流程、版本）
// 2. 長 SHA 只顯示 7 碼＋「複製」，滑過看全長；長字串自動換行；整個視窗沒有橫向捲軸
// 3. 回覆框在主欄底部；Esc 關閉；網址帶卡號（#card/…），重新整理還在；訊息頁也是置中大彈窗（不再靠右並排）
// 4. 手機 375：全螢幕；資訊欄收成標題下一列小標籤，「詳細資訊」展開
// 畫面截圖：設 CARD_MODAL_SHOTS=資料夾 就存 1280／375 的圖（給 UX 驗收）
import './test-home.mjs';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { findBrowser, startKit, until } from './browser-kit.js';

if (!findBrowser()) { console.log('card-modal-ui-test：略過（找不到 Chrome／Edge）'); process.exit(0); }
const kit = await startKit('card-modal');
const project = '預設專案', route = '/p/main';
try {
  const human = (await kit.call(null, '/api/join', 'POST', { name: '林小安', role: 'PO' })).body;
  const call = async (url, body, token = human.token, method = 'POST') => { const r = await kit.call(token, url, method, body); assert.ok(r.status < 300, url + ' ' + JSON.stringify(r.body)); return r.body; };
  const pg = await call('/api/my-ais', { projects: [project], roleKey: 'PG', role: '程式開發', name: '示範開發', duties: 't', style: 't', autonomy: 't', mustConfirm: 't', handoff: 't' });
  // 專案套流程（開發 → 審查），卡片有獨立的流程區。
  const step = { dependsOn: [], skipWhen: 'never', approval: { required: false, count: 1, allowAuthor: false, eligibleIds: [] }, assignee: { kind: 'role', id: 'PG' } };
  await call(`/api/projects/${encodeURIComponent(project)}/workflow`, { mode: 'configured', baseRevision: 0, repositories: [], flows: [{ id: 'main', name: '交付', cardTypes: ['工作'], isDefault: true, emergency: false, steps: [{ ...step, id: 'dev', name: '開發', action: 'develop', completion: 'manual' }, { ...step, id: 'check', name: '審查', action: 'custom', completion: 'reviewPassed', dependsOn: ['dev'] }] }] }, human.token, 'PUT');
  const SHA = '3f9c2a7' + 'b'.repeat(33), SHA2 = 'c0ffee1' + 'd'.repeat(33), LONG = 'docs/' + 'very-long-path-without-spaces-'.repeat(8) + 'end.md';
  const card = await call('/api/cards', { project, title: '示範：登入頁在手機上按鈕被擋住', reason: `長路徑 ${LONG} 也要換行`, criteria: '手機 375 登入鈕整顆看得到\n電腦 1280 不變', ownerId: pg.participantId, requestId: 'card-modal' }, pg.token);
  await call(`/api/cards/${card.cardId}/review-request`, { version: SHA2, note: '請審', tests: [{ name: 'ui', passed: true }], reviewerId: human.participant.participantId }, pg.token);
  await call(`/api/cards/${card.cardId}/handover`, { toId: human.participant.participantId, progress: `第二輪修好，審查通過。demo/201 ${SHA}`, nextStep: '請驗收' }, pg.token);

  const { js, login, cdp, key } = await kit.browser(1280, 850);
  const size = (width, height) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
  const ready = (sel, label = sel) => until(() => js(`!!document.querySelector(${JSON.stringify(sel)})`), 15000, label);
  async function capture(name) {
    const dir = process.env.CARD_MODAL_SHOTS;
    if (!dir) return;
    fs.mkdirSync(dir, { recursive: true });
    const pic = await cdp('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(dir, name + '.png'), Buffer.from(pic.result.data, 'base64'));
  }
  const box = sel => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return r && { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
  // 視窗裡任何一個元素都不能比它的容器寬（有橫向捲軸＝scrollWidth > clientWidth）
  const hOverflow = () => js(`[...document.querySelectorAll('#card-drawer .drawer, #card-drawer .drawer *')].filter(e => { const s = getComputedStyle(e); return e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0 && /auto|scroll/.test(s.overflowX); }).map(e => e.className || e.tagName)`);
  const pageOverflow = () => js('document.documentElement.scrollWidth > innerWidth + 1');
  const openIt = async () => { await ready(`[data-card="${card.cardId}"]`, '看板上的卡'); await js(`document.querySelector('[data-card="${card.cardId}"]').click(); true`); await ready('#card-drawer .drawer-side .dside', '卡片大彈窗'); };

  // 1. 1280 工作頁
  await size(1280, 850);
  await login(human.token, route + '/work');
  await openIt();
  const d = await box('#card-drawer .drawer');
  assert.equal(Math.round(d.w), 1120, '寬 1120：' + JSON.stringify(d));
  assert.equal(Math.round(d.h), 850 - 64, '高＝畫面−64');
  assert.ok(Math.abs(d.x - (1280 - d.w) / 2) <= 1 && Math.abs(d.y - 32) <= 1, '置中：' + JSON.stringify(d));
  assert.match(await js("getComputedStyle(document.querySelector('#card-drawer .drawer-overlay')).backgroundColor"), /rgba\(15, 23, 42, 0\.4\)/, '背後變暗');
  const side = await box('#card-drawer .drawer-side'), main = await box('#card-drawer .drawer-main');
  assert.equal(Math.round(side.w), 280, '右欄 280px');
  assert.ok(side.x > main.x && Math.abs(main.x + main.w - side.x) <= 1, '主欄在左、資訊欄在右');
  const sideText = await js("document.querySelector('#card-drawer .dside').innerText");
  for (const k of ['狀態', '負責', '專案', '版本']) assert.match(sideText, new RegExp(k), `資訊欄有「${k}」：${sideText}`);
  assert.deepEqual(await js("Array.from(document.querySelectorAll('.drawer .btn.primary')).map(b => b.dataset.act)"), ['ver-ok'], '驗收是卡片視窗唯一主要按鈕');
  assert.match(sideText, /林小安/, '交接後負責人是驗收的人'); assert.match(sideText, /c0ffee1/);
  assert.ok(!sideText.includes(SHA2), '資訊欄的版本只顯示 7 碼');
  assert.match(await js("document.querySelector('#card-drawer [data-flow]')?.textContent || ''"), /開發[\s\S]*審查/, '獨立流程區列出兩步');
  // 狀態、負責只在標題膠囊與右欄：主欄那列只留「改狀態 ▾」和「⋯」
  assert.equal(await js("document.querySelectorAll('#card-drawer .drawer-status .cst-pill').length"), 0, '主欄那列沒有狀態膠囊');
  assert.doesNotMatch(await js("document.querySelector('#card-drawer .drawer-status').innerText"), /負責/, '主欄那列沒有「負責：…」');
  // 2. 長 SHA：7 碼＋複製、滑過看全長；內文不出現 40 碼全文
  const shas = await js(`[...document.querySelectorAll('#card-drawer .sha')].map(s => ({ t: s.querySelector('.sha-short').textContent, title: s.querySelector('.sha-short').title, copy: s.querySelector('[data-copy-sha]')?.dataset.copySha || '' }))`);
  assert.ok(shas.some(s => s.t === '3f9c2a7' && s.title === SHA && s.copy === SHA), '交接裡的 SHA 變 7 碼＋複製：' + JSON.stringify(shas));
  assert.ok(shas.some(s => s.t === 'c0ffee1' && s.copy === SHA2), '版本 7 碼＋複製');
  assert.ok(!(await js("document.querySelector('#card-drawer .drawer-body').innerText")).includes(SHA), '內文不顯示 40 碼全文');
  // 無頭瀏覽器沒有剪貼簿權限：換成記下寫入的內容
  await js("navigator.clipboard.writeText = async t => { window.__copied = t; }; document.querySelector('#card-drawer .drawer-body [data-copy-sha]').click(); true");
  await until(() => js("document.querySelector('#toast')?.textContent?.includes('已複製 SHA 全文')"), 5000, '複製提示');
  assert.equal(await js('window.__copied'), SHA, '複製的是 40 碼全文');
  assert.deepEqual(await hOverflow(), [], '1280 沒有橫向捲軸');
  assert.equal(await pageOverflow(), false, '1280 整頁沒有橫向捲軸');
  // 3. 回覆框在主欄底部
  const cmp = await box('#card-drawer .drawer-main .dcompose');
  assert.ok(cmp && Math.abs(cmp.y + cmp.h - (main.y + main.h)) <= 2, '回覆框貼在主欄底部：' + JSON.stringify({ cmp, main }));
  await capture('1280-work');
  // 網址帶卡號；重新整理還在
  assert.equal(await js('location.hash'), '#card/' + card.cardId);
  await js('location.reload(); true');
  await until(() => js("document.querySelector('#app')?.hidden === false"), 20000, '重新整理');
  await ready('#card-drawer .dside', '重新整理後卡片還開著');
  assert.match(await js("document.querySelector('#drawer-title').textContent"), /登入頁在手機上按鈕被擋住/);
  // Esc 關閉、網址拿掉卡號
  await js("document.querySelector('#card-drawer .modal-x').focus(); true");
  await key('Escape');
  await until(() => js("!document.querySelector('#card-drawer')"), 5000, 'Esc 關閉');
  assert.equal(await js('location.hash'), '', '關掉後網址不帶卡號');

  // 訊息頁要捲得動：前後各塞一些訊息，中間一則提到這張卡（訊息裡會出現卡片膠囊）
  for (let i = 0; i < 25; i++) await call("/api/messages", { project, requestId: "fill-a" + i, text: "前面的訊息 " + i });
  await call("/api/messages", { project, requestId: "cap-msg", text: card.cardId + " 這張請看一下" });
  for (let i = 0; i < 25; i++) await call("/api/messages", { project, requestId: "fill-b" + i, text: "後面的訊息 " + i });
  // 訊息頁也是置中大彈窗（不靠右並排）
  await login(human.token, route + '/messages');
  await js(`location.hash = '#card/${card.cardId}'; location.reload(); true`);
  await until(() => js("document.querySelector('#app')?.hidden === false"), 20000, '訊息頁重新整理');
  await ready('#card-drawer .dside', '訊息頁開卡');
  assert.equal(await js("document.querySelector('#card-drawer').classList.contains('docked') || document.body.classList.contains('drawer-docked')"), false, '訊息頁不再靠右並排');
  const dm = await box('#card-drawer .drawer');
  assert.ok(Math.abs(dm.x - (1280 - dm.w) / 2) <= 1, '訊息頁也置中');
  await capture('1280-messages');
  await js("document.querySelector('#card-drawer [data-close-drawer]').click(); true");
  // 從訊息裡的卡片膠囊打開、再關掉：訊息捲動位置不變、焦點回到剛點的膠囊
  const capSel = '#messages [data-cap="' + card.cardId + '"]';
  await ready(capSel, "訊息裡的卡片膠囊");
  const before = await js("(() => { const cap = [...document.querySelectorAll(" + JSON.stringify(capSel) + ")].pop(); cap.dataset.pick = '1'; cap.scrollIntoView({ block: 'center' }); return document.querySelector('#messages').scrollTop; })()");
  assert.ok(before > 0, "訊息有往上捲（不在最底）：" + before);
  await js("document.querySelector('[data-pick]').click(); true");
  await ready("#card-drawer .dside", "從膠囊打開");
  await js("document.querySelector('#card-drawer [data-close-drawer]').click(); true");
  await until(() => js("!document.querySelector('#card-drawer')"), 5000, "關掉");
  const after = await js("(() => ({ top: document.querySelector('#messages').scrollTop, cap: document.activeElement?.dataset?.cap || '', same: document.activeElement?.dataset?.pick === '1' }))()");
  assert.ok(Math.abs(after.top - before) <= 2, "關掉後訊息捲動位置不變：" + JSON.stringify({ before, after }));
  assert.ok(after.cap === card.cardId && after.same, "焦點回到剛點的那個卡片膠囊：" + JSON.stringify(after));

  // 4. 手機 375：全螢幕、小標籤、詳細資訊展開
  await size(375, 812);
  await login(human.token, route + '/work');
  await openIt();
  const m = await box('#card-drawer .drawer');
  assert.deepEqual([Math.round(m.x), Math.round(m.y), Math.round(m.w), Math.round(m.h)], [0, 0, 375, 812], '手機全螢幕：' + JSON.stringify(m));
  assert.equal(await js("getComputedStyle(document.querySelector('#card-drawer .drawer-side')).display"), 'none', '資訊欄先收起來');
  const chips = await js("[...document.querySelectorAll('#card-drawer .drawer-chips .dchip')].map(e => e.textContent)");
  assert.ok(chips.includes('林小安') && chips.includes('c0ffee1'), '標題下小標籤：狀態、負責、版本 ' + JSON.stringify(chips));
  await capture('375-closed');
  await js("document.querySelector('#card-drawer [data-side-toggle]').click(); true");
  assert.equal(await js("getComputedStyle(document.querySelector('#card-drawer .drawer-side')).display"), 'block', '「詳細資訊」展開資訊欄');
  assert.equal(await js("document.querySelector('#card-drawer [data-side-toggle]').getAttribute('aria-expanded')"), 'true');
  assert.deepEqual(await hOverflow(), [], '375 沒有橫向捲軸');
  assert.equal(await pageOverflow(), false, '375 整頁沒有橫向捲軸');
  await capture('375-details');
  // 5. 英文介面：資訊欄、小標籤、複製鈕都是英文
  await js("localStorage.setItem('aigile-lang', 'en'); location.reload(); true");
  await until(() => js("document.querySelector('#app')?.hidden === false"), 20000, '英文介面');
  await ready('#card-drawer .dside', '英文介面開卡');
  const enSide = await js("document.querySelector('#card-drawer .dside').innerText");
  for (const k of ['Status', 'Owner', 'Project', 'Version', 'Copy']) assert.match(enSide, new RegExp(k), '英文資訊欄：' + enSide);
  assert.match(await js("document.querySelector('#card-drawer [data-side-toggle]').textContent"), /Details/);
  const st = await js("(() => { const s = document.querySelector('#card-drawer .drawer-status'), m = s.querySelector('.more-acts').getBoundingClientRect(); return { more: m.right, row: s.getBoundingClientRect().right, kids: [...s.children].map(c => c.className + ':' + Math.round(c.getBoundingClientRect().width)) }; })()");
  assert.deepEqual(await hOverflow(), [], '英文 375 沒有橫向捲軸');
  assert.equal(await pageOverflow(), false, '英文 375 整頁沒有橫向捲軸');
  assert.ok(st.more <= st.row + 1, '英文 375：「⋯」整顆在這一列裡：' + JSON.stringify(st));
  await capture('375-en');
  console.log('card-modal-ui-test：全部通過');
} catch (e) {
  console.error('card-modal-ui-test 失敗：', e.stack || e.message);
  process.exitCode = 1;
} finally {
  await kit.stop();
}
