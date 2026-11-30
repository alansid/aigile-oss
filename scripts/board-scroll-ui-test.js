// 畫面測試：看板卡片多時，每欄自己上下捲；卡片不超出欄寬
// A. 1280／1680／1920、縮放 100%／125%：60 張的欄滾輪捲得到最後一張，整頁不多出捲軸，欄頭固定、左右捲軸照舊
// B. 長 SHA、長網址、長名字的卡片不超出欄寬，日期、按鈕看得到
// C. 重畫後，欄內與左右捲動位置不跳；拖到欄的上下緣自動捲那一欄
// D. 375 照舊：一次一欄、整頁捲，不橫向捲動
// 用法：node scripts/board-scroll-ui-test.js（截圖：BOARD_SCROLL_SHOTS=資料夾）
import './test-home.mjs';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { startKit, findBrowser, until, sleep } from './browser-kit.js';

if (!findBrowser()) { console.log('board-scroll-ui-test：略過（找不到 Chrome／Edge）'); process.exit(0); }
const kit = await startKit('bscroll');
try {
  const { call, sql } = kit;
  const join = async (name, role) => (await call(null, '/api/join', 'POST', { name, role })).body;
  const lin = await join('林小安', 'PO'), chen = await join('名字很長很長的測試與發布助手', 'PG');
  const uid = lin.participant.participantId, cid = chen.participant.participantId;
  await call(lin.token, `/api/participants/${cid}/projects`, 'PUT', { projects: ['預設專案'] });
  const first = (await call(lin.token, '/api/cards', 'POST', { project: '預設專案', title: '最舊的一張', status: '進行中', ownerId: uid, requestId: 'bs-first' })).body;
  sql('UPDATE cards SET created_at = ?, updated_at = ? WHERE seq = 1', '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z');
  const at = new Date(Date.now() - 86400000).toISOString();
  const add = (from, to, st, owner, next, done) => sql(`WITH RECURSIVE cnt(n) AS (SELECT ${from} UNION ALL SELECT n + 1 FROM cnt WHERE n < ${to})
    INSERT INTO cards (uid, type, title, owner_id, status, created_by, project, proj_no, version, created_at, updated_at, next, done_by, done_at)
    SELECT 'ubs_' || n, '工作', '看板排版測試第 ' || n || ' 張：標題長一點會換行', ?, ?, ?, '預設專案', n, 1, ?, ?, ?, ?, ? FROM cnt`,
    owner, st, uid, at, at, next, done ? cid : null, done ? at : null);
  add(2, 60, '進行中', cid, '版本 0208a1dc19e962b8dd73364d287c44897ea4455d0208a1dc19e962b8dd73364d287c44897ea4455d 交給測試');
  add(61, 70, '待處理', cid, 'https://example.invalid/very/long/path/without/any/break/opportunity/at/all/index.html');
  add(71, 72, '待整理', uid, '短');
  add(73, 92, '已完成', cid, '等驗收', true);

  const { js, login, cdp } = await kit.browser(1680, 900);
  const J = async code => JSON.parse(await js(`JSON.stringify(${code})`));
  const size = (w, h, dpr = 1) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile: w < 700 });
  const shot = async name => { if (!process.env.BOARD_SCROLL_SHOTS) return; fs.mkdirSync(process.env.BOARD_SCROLL_SHOTS, { recursive: true }); await sleep(350); fs.writeFileSync(path.join(process.env.BOARD_SCROLL_SHOTS, name + '.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); };
  const COL = '.bcol[data-col="進行中"]';
  const pos = () => J(`({ top: document.querySelector('${COL}').scrollTop, left: document.querySelector('.board').scrollLeft })`);
  const open = async (w, h, dpr) => {
    await size(w, h, dpr);
    await login(lin.token, '/p/main/work');
    await until(() => js("!!document.querySelector('[data-view=\"B\"]')"), 15000, '工作頁');
    await js("document.querySelector('[data-view=\"B\"]').click(); true");
    if (w < 700) {
      await until(() => js("!!document.querySelector('[data-mcol=\"進行中\"]')"), 15000, '手機看板');
      await js("document.querySelector('[data-mcol=\"進行中\"]').click(); true");
    }
    await until(() => js(`document.querySelectorAll('${COL} [data-card]').length === 60`), 15000, '60 張');
    await sleep(200);
  };
  // 縮放 125%：同一個螢幕，CSS 像素變少
  for (const [label, w, h, dpr] of [['1280', 1280, 800, 1], ['1680', 1680, 900, 1], ['1920', 1920, 1000, 1], ['1680-125%', 1344, 720, 1.25]]) {
    await open(w, h, dpr);
    const m = await J(`(() => { const c = document.querySelector('${COL}'), b = document.querySelector('.board'), p = document.querySelector('#page-work'), r = c.getBoundingClientRect();
      const over = [...document.querySelectorAll('.bcol')].flatMap(col => { const inner = col.getBoundingClientRect().left + col.clientLeft + col.clientWidth;
        return [...col.querySelectorAll('.ctile, .ctile *, .cmini')].filter(x => x.offsetParent && x.getBoundingClientRect().right > Math.ceil(inner)).map(x => col.dataset.col + ' ' + x.className); });
      return { colBottom: Math.round(r.bottom), boardBottom: Math.round(b.getBoundingClientRect().bottom), vh: innerHeight, scroll: c.scrollHeight > c.clientHeight + 50,
        page: p.scrollHeight - p.clientHeight, doc: document.documentElement.scrollHeight - innerHeight, colX: [...document.querySelectorAll('.bcol')].filter(x => x.scrollWidth > x.clientWidth + 1).map(x => x.dataset.col), over: [...new Set(over)].slice(0, 6), colH: Math.round(r.height) }; })()`);
    if (process.env.BOARD_SCROLL_DEBUG) console.log(label, JSON.stringify(m));
    assert.ok(m.colBottom <= m.vh && m.boardBottom <= m.vh, `A ${label} 欄在畫面內：${JSON.stringify(m)}`);
    assert.ok(m.scroll && m.colH > 250, `A ${label} 欄內可捲：${JSON.stringify(m)}`);
    assert.ok(m.page <= 1 && m.doc <= 1, `A ${label} 整頁不多出捲軸：${JSON.stringify(m)}`);
    assert.deepEqual(m.colX, [], `B ${label} 欄不橫向超出`);
    assert.deepEqual(m.over, [], `B ${label} 卡片內容不超出欄寬`);
    assert.ok(await js(`[...document.querySelectorAll('.ctile-foot > .small:last-child')].every(x => x.scrollWidth <= x.clientWidth + 1 && x.getClientRects().length === 1)`), `B ${label} 日期一行、完整`);
    // 滾輪在卡片上捲到底（送真的滑鼠滾輪，不是直接設 scrollTop）
    const p = await J(`(() => { const r = document.querySelector('${COL} .ctile').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 30 }; })()`);
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
    for (let i = 0; i < 12; i++) await cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: p.x, y: p.y, deltaX: 0, deltaY: 2000 });
    await until(() => js(`(() => { const c = document.querySelector('${COL}'); return c.scrollTop > 500 && c.scrollTop + c.clientHeight >= c.scrollHeight - 2; })()`), 8000, `A ${label} 滾輪捲到底`);
    const e = await J(`(() => { const c = document.querySelector('${COL}'), r = c.getBoundingClientRect(), l = document.querySelector('${COL} [data-card="${first.cardId}"]').getBoundingClientRect(), hd = c.querySelector('.bcol-head').getBoundingClientRect(); return { last: l.bottom <= r.bottom && l.top >= r.top, head: hd.top >= r.top - 12 && hd.bottom < r.top + 80 }; })()`);
    assert.ok(e.last, `A ${label} 最後一張看得到底`);
    assert.ok(e.head, `A ${label} 欄頭固定`);
    await shot(label + '-捲到底');
    await js(`document.querySelector('${COL}').scrollTop = 0; true`);
    await shot(label);
    if (label !== '1280') continue;
    assert.ok(await js("(() => { const b = document.querySelector('.board'); b.scrollLeft = 9999; return b.scrollWidth <= b.clientWidth || b.scrollLeft > 0; })()"), 'A 左右捲軸照舊');
    // C 重畫（即時更新也走同一段）：欄內與左右位置都留著
    await js(`document.querySelector('${COL}').scrollTop = 900; true`);
    const before = await pos();
    assert.equal(before.top, 900);
    await js("document.querySelector('.board').__old = 1; document.querySelector('[data-view=\"B\"]').click(); true");
    await until(() => js("!document.querySelector('.board').__old"), 5000, '重畫');
    assert.deepEqual(await pos(), before, 'C 重畫後捲動位置不跳');
    // C 拖到長欄下緣、上緣自動捲那一欄
    await js("document.querySelector('.board').scrollLeft = 0; true");
    const drag = edge => js(`(() => { const c = document.querySelector('${COL}'), t = document.querySelector('.bcol[data-col="待處理"] .ctile'), dt = new DataTransfer(), r = c.getBoundingClientRect(), s = c.scrollTop;
      t.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
      c.querySelector('.ctile').dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + r.width / 2, clientY: ${edge === 'bottom' ? 'r.bottom - 10' : 'r.top + 10'} }));
      const d = c.scrollTop - s; t.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt })); return d; })()`);
    assert.ok(await drag('bottom') > 0, 'C 拖到下緣往下捲那一欄');
    assert.ok(await drag('top') < 0, 'C 拖到上緣往上捲那一欄');
  }
  // ---------- D 手機 ----------
  await open(375, 800);
  const d = await J(`(() => { const p = document.querySelector('#page-work'), c = document.querySelector('${COL}'); p.scrollTop = 99999; return { x: document.documentElement.scrollWidth > innerWidth + 1, colX: c.scrollWidth > c.clientWidth + 1, cols: document.querySelectorAll('.bcol').length, inner: Math.max(0, c.scrollHeight - c.clientHeight), moved: p.scrollTop > 500, last: document.querySelector('${COL} [data-card="${first.cardId}"]').getBoundingClientRect().bottom <= innerHeight + 1 }; })()`);
  assert.deepEqual(d, { x: false, colX: false, cols: 1, inner: 0, moved: true, last: true }, 'D 375 照舊');
  await js("document.querySelector('#page-work').scrollTop = 0; true");
  await shot('375');
  console.log('board-scroll-ui-test：全部通過');
} catch (e) {
  console.error('board-scroll-ui-test 失敗：', e.message);
  process.exitCode = 1;
} finally {
  await kit.stop();
}
