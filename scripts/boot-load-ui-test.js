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
  const ai = (await call(liu.token, '/api/my-ais', 'POST', { projects: [PJ], roleKey: 'PG', role: '程式開發', name: '程式助手', duties: 'x', style: 'x', autonomy: 'x', mustConfirm: 'x', handoff: 'x' })).body;
  const aiTok = kit.aiToken(ai.participantId);
  const K = (await call(aiTok, '/api/cards', 'POST', { requestId: 'k', project: PJ, title: '標題版本一', ownerId: ai.participantId, status: '進行中' })).body;
  assert.ok(K.cardId, '建卡：' + JSON.stringify(K));
  // 一般成員上傳兩個含腳本的技能，等管理員（劉昱志）核准
  const chen = (await call(null, '/api/join', 'POST', { name: '陳大文', role: 'PG' })).body;
  assert.equal((await call(liu.token, `/api/participants/${chen.participant.participantId}/projects`, 'PUT', { projects: [PJ] })).status, 200);
  for (const n of ['deploy-check', 'lint-check']) assert.equal((await call(chen.token, `/api/projects/${encodeURIComponent(PJ)}/skills`, 'POST', { files: [{ path: 'SKILL.md', text: `---\nname: ${n}\ndescription: 檢查\n---\n照著做\n` }, { path: 'scripts/run.sh', text: 'echo hi\n' }] })).body.status, 'pending', n + ' 等核准');
  const retitle = async title => { const c = (await call(aiTok, `/api/cards/${K.cardId}`)).body; assert.equal((await call(aiTok, `/api/cards/${K.cardId}`, 'PATCH', { title, version: c.version })).status, 200); };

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
  // 3. 晚到的舊回覆不蓋掉新結果：先發的讀取故意晚回來（伺服器照常回答，只是瀏覽器晚交給程式）
  await js(`(() => {
    const of = window.fetch; window.__holds = [];
    window.fetch = function (u, o) {
      const p = of.call(this, u, o), h = window.__holds.find(x => !x.used && x.re.test(String(u)));
      if (!h) return p;
      h.used = true;
      return new Promise((res, rej) => { h.release = () => (h.fail ? rej(new TypeError('Failed to fetch')) : res(p)); }); // fail：晚到時當成連線失敗
    };
    window.__now = Date.now.bind(Date); window.__shift = 0;
    return true;
  })()`);
  const hold = (re, fail = false) => js(`window.__holds.push({ re: ${re}, fail: ${fail} }) - 1`);
  const held = i => until(() => js(`window.__holds[${i}].used`), 15000, '先發的讀取已送出');
  const release = async i => { await js(`window.__holds[${i}].release(); true`); await new Promise(r => setTimeout(r, 800)); };
  const poll = ms => js(`window.__shift += ${ms}; Date.now = () => window.__now() + window.__shift; document.dispatchEvent(new Event('visibilitychange')); true`); // 讓輪詢以為過了一段時間：重讀團隊狀態、增量同步卡片

  // 團隊狀態：舊的（程式助手在做「標題版本一」）晚到，不能把新的（「團隊版本二」）蓋回去
  const aiChip = `[...document.querySelectorAll('#team-bar [data-team]')].some(b => b.title.includes('程式助手') && b.title.includes('團隊版本二'))`;
  assert.equal(await js(aiChip), false, '一開始程式助手在做標題版本一');
  const ht = await hold('/\\/api\\/team-status$/');
  await poll(400_000); await held(ht);
  await retitle('團隊版本二');
  await poll(400_000);
  await until(() => js(aiChip), 15000, '新的團隊狀態顯示程式助手在做團隊版本二');
  await release(ht);
  assert.equal(await js(aiChip), true, '舊的團隊狀態晚到，畫面不回到標題版本一');

  // 卡片增量同步：舊的同步（標題版本二）晚到，不能把新的（標題版本三）蓋回去
  await js(`history.pushState(null, '', '/p/' + encodeURIComponent(${JSON.stringify(PJ)}) + '/work'); dispatchEvent(new PopStateEvent('popstate')); true`); // 換到看板（不重新載入，攔截照舊有效）
  const boardHas = t => js(`document.querySelector('#page-work')?.innerText.includes(${JSON.stringify(t)})`);
  await until(async () => await boardHas('團隊版本二') || await boardHas('標題版本一'), 15000, '看板顯示卡片');
  await retitle('標題版本二');
  const hc = await hold('/\\/api\\/cards\\?since=/');
  await poll(100_000); await held(hc);
  await retitle('標題版本三');
  await poll(100_000);
  await until(() => boardHas('標題版本三'), 15000, '新的同步把標題改成版本三');
  await release(hc);
  assert.ok(await boardHas('標題版本三') && !(await boardHas('標題版本二')), '舊的同步晚到，看板不回到版本二');

  // 建議清單：舊的（還沒有「建議二號」）晚到，不能把新的蓋掉
  const hg = await hold('/\\/api\\/suggestions\\?/');
  await poll(100_000); await held(hg);
  assert.ok((await call(aiTok, '/api/suggestions', 'POST', { requestId: 'sg2', kind: 'create', project: PJ, title: '建議二號', ownerId: liu.participant.participantId, why: '測試用' })).status < 300);
  await poll(100_000);
  await until(() => boardHas('建議二號'), 15000, '新的同步顯示建議二號');
  await release(hg);
  assert.ok(await boardHas('建議二號'), '舊的建議清單晚到，看板上的新建議不被蓋掉');

  // 技能清單：舊的請求晚到又失敗，不能清掉核准後重讀的新清單
  await js(`history.pushState(null, '', '/p/' + encodeURIComponent(${JSON.stringify(PJ)}) + '/inbox'); dispatchEvent(new PopStateEvent('popstate')); true`);
  const skRows = () => js(`document.querySelectorAll('#page-work [data-skrev-row]').length`);
  await until(async () => (await skRows()) === 2, 15000, '要你處理列出兩個待核准技能');
  const hs = await hold('/\\/api\\/skills$/', true);
  await poll(400_000); await held(hs); // 收件匣定時重讀 → 加入申請與技能清單（先發、之後會失敗）
  await js(`document.querySelector('#page-work [data-lead-skok]').click(); true`);
  await until(() => js(`!!document.querySelector('.confirm-root [data-ok]')`), 10000, '核准確認視窗');
  await js(`document.querySelector('.confirm-root [data-ok]').click(); true`);
  await until(async () => (await skRows()) === 1, 15000, '核准後重讀，剩一個待核准');
  await release(hs);
  assert.equal(await skRows(), 1, '舊的技能請求晚到又失敗，不清掉新的清單');

  console.log('boot-load-ui-test：通過', JSON.stringify({ boot: boot.length, scans: r.scans, nested: r2.scans }));
} finally {
  await kit.stop();
}
