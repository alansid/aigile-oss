// 開頁載入畫面測試（真的瀏覽器）：開頁變慢的兩個原因
// 1. 一次放進很多元素時，下拉選單／摺疊箭頭／頭像的處理只掃一次，不是每個元素都把整個列表重掃（600 則訊息原本掃 600 次）
// 2. 開頁時卡片、團隊狀態、技能清單各只抓一次；團隊狀態和卡片第一頁跟訊息一起發出，不用等訊息畫好
// 用法：node scripts/boot-load-ui-test.js
import assert from 'node:assert/strict';
import { startKit, findBrowser, until } from './browser-kit.js';

if (!findBrowser()) { console.log('boot-load-ui-test：略過（找不到 Chrome／Edge）'); process.exit(0); }

const kit = await startKit('bootload');
try {
  const { call } = kit;
  const liu = (await call(null, '/api/join', 'POST', { name: '劉昱志', role: 'PO' })).body;
  const PJ = (await call(liu.token, '/api/projects')).body.items[0].id;
  for (let i = 0; i < 30; i++) assert.equal((await call(liu.token, '/api/messages', 'POST', { requestId: 'm' + i, project: PJ, text: `第 ${i} 則` })).status < 300, true);
  for (let i = 0; i < 5; i++) assert.ok((await call(liu.token, '/api/cards', 'POST', { requestId: 'c' + i, project: PJ, title: `卡 ${i}`, status: '待處理' })).status < 300);

  const { js, login } = await kit.browser();
  await login(liu.token, '/');
  await until(() => js("performance.getEntriesByType('resource').some(e => e.name.includes('/api/suggestions'))"), 20000, '開頁載入卡片後的建議');
  await new Promise(r => setTimeout(r, 800));

  // 2. 開頁時每支只抓一次
  const boot = await js(`performance.getEntriesByType('resource').map(e => new URL(e.name)).filter(u => u.pathname.startsWith('/api/')).map(u => u.pathname + u.search)`);
  const count = p => boot.filter(u => p.test(u)).length;
  assert.equal(count(/^\/api\/cards\?status=open&[^]*offset=0/), 1, '未結案卡片第一頁只抓一次：' + boot.join(' '));
  assert.equal(count(/^\/api\/team-status$/), 1, '團隊狀態只抓一次：' + boot.join(' '));
  assert.equal(count(/^\/api\/skills$/), 1, '技能清單只抓一次（管理員待處理與加入申請共用）：' + boot.join(' '));
  assert.equal(count(/^\/api\/suggestions/), 1, '建議清單只抓一次：' + boot.join(' '));
  const at = await js(`(() => { const r = performance.getEntriesByType('resource'); const f = p => r.find(e => new URL(e.name).pathname + new URL(e.name).search === p || (p.endsWith('*') && (new URL(e.name).pathname + new URL(e.name).search).startsWith(p.slice(0, -1)))); const m = r.find(e => new URL(e.name).pathname === '/api/messages'); return { msgEnd: m.responseEnd, team: f('/api/team-status').startTime, cards: f('/api/cards?status=open*').startTime }; })()`);
  assert.ok(at.team < at.msgEnd && at.cards < at.msgEnd, '團隊狀態、卡片第一頁在訊息回來前就發出：' + JSON.stringify(at));

  // 1. 一次加 400 個元素：每個上一層只掃一次
  const r = await js(`(async () => {
    const box = document.createElement('div'); box.id = 't506'; document.body.appendChild(box);
    await new Promise(r => setTimeout(r, 50));
    let n = 0; const orig = Element.prototype.querySelectorAll;
    Element.prototype.querySelectorAll = function (...a) { if (this === box) n++; return orig.apply(this, a); };
    try {
      for (let i = 0; i < 400; i++) {
        const row = document.createElement('div');
        row.innerHTML = i === 7 ? '<select data-ui-sel><option>甲</option></select><details class="ui-fold"><summary>看更多</summary></details>' : '<span>列 ' + i + '</span>';
        box.appendChild(row);
      }
      const sel = document.createElement('select'); sel.setAttribute('data-ui-sel', ''); sel.innerHTML = '<option>乙</option>';
      box.appendChild(sel); // 直接加進來的元素本身也要處理
      await new Promise(r => setTimeout(r, 50));
    } finally { Element.prototype.querySelectorAll = orig; }
    const out = { scans: n, wrapped: box.querySelectorAll('.ui-sel > select[data-ui-sel]').length, chev: box.querySelectorAll('details.ui-fold > summary > .ui-chev').length };
    box.remove();
    return out;
  })()`);
  assert.equal(r.wrapped, 2, '列裡的下拉和直接加進來的下拉都換成自訂下拉：' + JSON.stringify(r));
  assert.equal(r.chev, 1, '摺疊加上小箭頭：' + JSON.stringify(r));
  assert.ok(r.scans <= 6, '400 個元素一次加進來，上一層只掃一次（原本每個元素各掃 3 次，約 1200 次）：' + JSON.stringify(r));

  // 分批加（兩個不同的上一層、其中一個在另一個裡面）：只掃外層
  const r2 = await js(`(async () => {
    const outer = document.createElement('div'); document.body.appendChild(outer);
    await new Promise(r => setTimeout(r, 50));
    let n = 0; const orig = Element.prototype.querySelectorAll;
    Element.prototype.querySelectorAll = function (...a) { if (this.closest?.('#t506b')) n++; return orig.apply(this, a); };
    outer.id = 't506b';
    try {
      const inner = document.createElement('div'); outer.appendChild(inner);
      for (let i = 0; i < 100; i++) inner.appendChild(document.createElement('span'));
      inner.insertAdjacentHTML('beforeend', '<select data-ui-sel><option>丙</option></select>');
      await new Promise(r => setTimeout(r, 50));
    } finally { Element.prototype.querySelectorAll = orig; }
    const out = { scans: n, wrapped: outer.querySelectorAll('.ui-sel > select[data-ui-sel]').length };
    outer.remove();
    return out;
  })()`);
  assert.equal(r2.wrapped, 1, '巢狀加入的下拉也處理到：' + JSON.stringify(r2));
  assert.ok(r2.scans <= 6, '外層已在這批裡，內層不再另外掃：' + JSON.stringify(r2));
  console.log('boot-load-ui-test：通過', JSON.stringify({ boot: boot.length, scans: r.scans, nested: r2.scans }));
} finally {
  await kit.stop();
}
