// 團隊頁標題與編輯 AI 視窗寬度畫面測試（真的瀏覽器）：
// 1. 團隊頁「沒在用的成員 (N)」標題跟「在用的成員 (N)」同字級、同粗細，保留收合；展開後也有同一列欄名、欄位對齊上面那區
// 2. 編輯／新增 AI 視窗：「角色顯示名稱」輸入框跟其他欄位一樣滿寬，頭像列滿寬、「更換」靠右
// 1280、375、英文都看；手機欄名照舊隱藏、沒有橫向捲動
// 用法：node scripts/team-inactive-layout-ui-test.js（設 TEAM_LAYOUT_SHOTS=資料夾 可另存截圖）
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { startKit, findBrowser, until, sleep } from './browser-kit.js';

if (!findBrowser()) { console.log('team-inactive-layout-ui-test：略過（找不到 Chrome／Edge）'); process.exit(0); }

const SHOTS = process.env.TEAM_LAYOUT_SHOTS ? path.resolve(process.env.TEAM_LAYOUT_SHOTS) : '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const kit = await startKit('tilu');
try {
  const { call, sql } = kit;
  const PJ = '預設專案';
  const liu = (await call(null, '/api/join', 'POST', { name: '林小安', role: 'PO' })).body;
  const mk = name => call(liu.token, '/api/my-ais', 'POST', { name, projects: [PJ], roleKey: 'PG', role: 'PG', duties: 'x', style: 'x', autonomy: 'x', mustConfirm: 'x', handoff: 'x' }).then(r => { assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body; });
  await mk('Worker-1');
  // 狀態標籤寬度不同的列：負責一張進行中的卡（在做）
  const busy = await mk('Worker-3');
  const card = await call(liu.token, '/api/cards', 'POST', { requestId: 'tm-busy', project: PJ, type: '工作', status: '進行中', title: '很長的工作標題用來看在做什麼欄位的起點', ownerId: busy.participantId || busy.id });
  assert.ok(card.status < 300, JSON.stringify(card.body));
  const old = await mk('Worker-2');
  sql('UPDATE participants SET token_expires_at = ? WHERE id = ?', Date.now() - 60_000, old.participantId || old.id);

  const { js, login, cdp } = await kit.browser(1280, 860);
  const size = (w, h) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 });
  const shot = async name => { if (!SHOTS) return; await sleep(200); fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); };
  const hscroll = () => js('document.documentElement.scrollWidth > document.documentElement.clientWidth + 1');

  // ---------- 1. 團隊頁 ----------
  const team = () => js(`(() => {
    const box = document.querySelector('.project-team');
    const act = [...box.querySelectorAll(':scope > h3')].find(h => /在用的成員|Active members/.test(h.textContent));
    const det = box.querySelector('details.inactive-members'), sum = det.querySelector(':scope > summary'), h = sum.querySelector('h3');
    const cs = e => getComputedStyle(e);
    const cols = el => el ? [...el.children].map(b => Math.round(b.getBoundingClientRect().left)) : null;
    const topCols = box.querySelector(':scope > .team-columns'), inCols = det.querySelector(':scope > .team-columns');
    return { act: act.textContent.trim(), inact: h?.textContent.trim() || '', actSize: cs(act).fontSize, actWeight: cs(act).fontWeight, actColor: cs(act).color,
      inSize: h && cs(h).fontSize, inWeight: h && cs(h).fontWeight, inColor: h && cs(h).color, chev: !!sum.querySelector(':scope > .ui-chev'), open: det.open,
      topCols: cols(topCols), inCols: cols(inCols), inColsShown: !!inCols && cs(inCols).display !== 'none', inText: inCols?.textContent || '',
      // 每一列（兩區）狀態標籤、在做什麼、最後出現的左邊；只算看得到的列
      rows: [...box.querySelectorAll('details.project-member')].filter(d => d.offsetParent).map(d => { const s = d.querySelector(':scope > summary'); return [s.children[2], s.children[3], s.children[4]].map(e => Math.round(e.getBoundingClientRect().left)); }) };
  })()`);
  // 欄名第 2～4 個（狀態、在做什麼、最後出現）跟每一列的內容左邊對齊（PO：狀態標籤寬度不同不能左右飄）
  const aligned = (t, tag) => {
    const head = t.topCols.slice(1);
    assert.ok(t.rows.length >= 2, tag + '至少兩列');
    for (const r of t.rows) assert.ok(r.every((x, i) => Math.abs(x - head[i]) <= 1), tag + '欄名和內容左對齊：' + JSON.stringify({ head, rows: t.rows }));
  };
  await login(liu.token, '/p/main/team');
  await until(() => js("!!document.querySelector('.project-team details.inactive-members')"), 15000, '團隊頁');
  let t = await team();
  assert.match(t.act, /^在用的成員 \(\d+\)$/, t.act);
  assert.equal(t.inact, '沒在用的成員 (1)', '沒在用的標題也是 h3：' + t.inact);
  assert.deepEqual([t.inSize, t.inWeight, t.inColor], [t.actSize, t.actWeight, t.actColor], '兩區標題同字級、同粗細、同顏色：' + JSON.stringify(t));
  assert.ok(t.chev && !t.open, '保留收合，前面有小箭頭');
  await shot('1-電腦1280-團隊頁-收合');
  await js("document.querySelector('details.inactive-members > summary').click(); true");
  await until(() => js("document.querySelector('details.inactive-members').open"), 3000, '展開');
  t = await team();
  assert.ok(t.inColsShown, '展開後有欄名');
  assert.equal(t.inText, '成員狀態在做什麼最後出現');
  assert.deepEqual(t.inCols, t.topCols, '欄名對齊上面那區：' + JSON.stringify([t.topCols, t.inCols]));
  aligned(t, '1280 ');
  await shot('2-電腦1280-團隊頁-展開');

  // ---------- 4. 搜尋框在頁首、沒有「篩選」開關；狀態小標籤＝快速篩選 ----------
  const visible = () => js("[...document.querySelectorAll('.project-team [data-person-search]')].filter(r => !r.hidden && r.offsetParent).map(r => r.querySelector('.tm-name').textContent)");
  assert.equal(await js("!!document.querySelector('#tb-page [data-tb-filter], .project-team [data-flt-toggle], #work-flt-drawer')"), false, '團隊頁沒有「篩選」開關和篩選列');
  assert.ok(await js("!!document.querySelector('#tb-page .tb-team-q')?.offsetParent"), '電腦：搜尋框在上方「團隊」那一排');
  await js("{ const i = document.querySelector('#tb-page .tb-team-q'); i.value = 'worker-1'; i.dispatchEvent(new Event('input', { bubbles: true })); true }");
  assert.deepEqual(await visible(), ['Worker-1'], '搜尋即時生效');
  await js("{ const i = document.querySelector('#tb-page .tb-team-q'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); true }");
  assert.equal((await visible()).length, 3);
  const chips = await js("[...document.querySelectorAll('.project-summary [data-team-rank]')].map(b => b.textContent.trim())");
  assert.deepEqual(chips, ['1 在做', '1 可能斷線'], '狀態小標籤：' + chips);
  await js("[...document.querySelectorAll('.project-summary [data-team-rank]')].find(b => /在做/.test(b.textContent)).click(); true");
  assert.deepEqual(await visible(), ['Worker-3'], '點「在做」只看在做的');
  assert.equal(await js("[...document.querySelectorAll('.project-summary [data-team-rank]')].find(b => /在做/.test(b.textContent)).getAttribute('aria-pressed')"), 'true');
  assert.equal(await js("document.querySelector('details.inactive-members').hidden"), true, '選了狀態就不列沒在用的');
  await shot('2b-電腦1280-團隊頁-只看在做');
  await js("[...document.querySelectorAll('.project-summary [data-team-rank]')].find(b => /在做/.test(b.textContent)).click(); true");
  assert.equal((await visible()).length, 3, '再點一次取消');
  assert.equal(await js("document.querySelector('details.inactive-members').hidden"), false);
  // 狀態小標籤不黏在上面：跟頁面頂端內容留正常間距、標籤靠左
  const sumTop = await js("(() => { const s = document.querySelector('.project-summary'), r = s.getBoundingClientRect(), b = s.querySelector('[data-team-rank]').getBoundingClientRect(), pg = document.querySelector('.project-team').getBoundingClientRect(); return { gap: Math.round(r.top - pg.top), chipLeft: Math.round(b.left - r.left) }; })()");
  assert.ok(sumTop.gap >= 12 && sumTop.chipLeft <= 1, '小標籤有間距、靠左：' + JSON.stringify(sumTop));

  await size(375, 800);
  await sleep(300);
  t = await team();
  assert.equal(t.inColsShown, false, '手機欄名照舊隱藏');
  assert.deepEqual([t.inSize, t.inWeight], [t.actSize, t.actWeight], '手機兩區標題也一樣');
  assert.equal(await hscroll(), false, '手機沒有橫向捲動');
  const mq = await js("(() => { const q = document.querySelector('.project-team .m-team-q'), h = q?.closest('header'); if (!q || !q.offsetParent) return null; const r = q.getBoundingClientRect(), hr = h.getBoundingClientRect(), s = document.querySelector('.project-summary').getBoundingClientRect(); return { w: Math.round(r.width), hw: Math.round(hr.width), gap: Math.round(s.top - r.bottom) }; })()");
  assert.ok(mq && Math.abs(mq.w - mq.hw) <= 1, '手機搜尋框整列：' + JSON.stringify(mq));
  assert.ok(mq.gap >= 8, '手機搜尋框跟小標籤之間有間距：' + JSON.stringify(mq));
  await shot('3-手機375-團隊頁-展開');

  // ---------- 2. 編輯 AI 視窗 ----------
  const form = () => js(`(() => {
    const f = document.querySelector('#ai-form'), w = e => Math.round(e.getBoundingClientRect().width), r = e => Math.round(e.getBoundingClientRect().right);
    const role = f.querySelector('input[name="role"]'), name = f.querySelector('input[name="name"]'), row = f.querySelector('.avatar-row'), btn = f.querySelector('#ai-avatar-change');
    return { role: w(role), name: w(name), row: w(row), roleR: r(role), btnR: r(btn), rowR: r(row), twoCol: !!role.closest('.two-col') };
  })()`);
  const check = (f, tag) => {
    assert.equal(f.twoCol, false, tag + '不再包在兩欄裡');
    assert.ok(Math.abs(f.role - f.name) <= 1, tag + '角色顯示名稱跟 AI 名稱一樣寬：' + JSON.stringify(f));
    assert.ok(Math.abs(f.row - f.name) <= 1, tag + '頭像列滿寬：' + JSON.stringify(f));
    assert.ok(Math.abs(f.btnR - f.rowR) <= 1, tag + '「更換」靠右：' + JSON.stringify(f));
  };
  const openEdit = async () => {
    await login(liu.token, '/my-ai');
    await until(() => js("!!document.querySelector('.ma-more')"), 15000, '我的 AI');
    await js("document.querySelector('.ma-more').click(); true");
    await until(() => js("!!document.querySelector('.ma-menu [data-act=\"edit\"]')"), 3000, '選單');
    await js("document.querySelector('.ma-menu [data-act=\"edit\"]').click(); true");
    await until(() => js("!!document.querySelector('#ai-form input[name=\"role\"]')?.value"), 5000, '編輯 AI 視窗');
    await sleep(200);
  };
  await size(1280, 860);
  await openEdit();
  check(await form(), '1280 編輯：');
  await shot('4-電腦1280-編輯AI');
  await size(375, 800);
  await sleep(300);
  check(await form(), '375 編輯：');
  assert.equal(await hscroll(), false);
  await shot('5-手機375-編輯AI');

  // 新增 AI 用同一段
  await size(1280, 860);
  await login(liu.token, '/my-ai');
  await until(() => js("!!document.querySelector('#ai-new')"), 15000, '新增鈕');
  await js("document.querySelector('#ai-new').click(); true");
  await until(() => js("!!document.querySelector('#ai-form[data-new] input[name=\"role\"]')"), 5000, '新增 AI 視窗');
  await sleep(200);
  check(await form(), '1280 新增：');

  // ---------- 3. 英文（有英文字典的版本才跑） ----------
  if (fs.existsSync('public/i18n/en.js')) {
  await js('localStorage.setItem("aigile-lang", "en"); true');
  await login(liu.token, '/p/main/team');
  await until(() => js("!!document.querySelector('.project-team details.inactive-members')"), 15000, '英文團隊頁');
  await js("document.querySelector('details.inactive-members > summary').click(); true");
  t = await team();
  assert.match(t.act, /^Active members \(\d+\)$/);
  assert.equal(t.inact, 'Inactive members (1)');
  assert.deepEqual([t.inSize, t.inWeight], [t.actSize, t.actWeight]);
  assert.equal(t.inText, 'MemberStatusWorking onLast seen');
  aligned(t, '英文 ');
  await shot('6-電腦1280-英文-團隊頁');
  }
  console.log('team-inactive-layout-ui-test：全部通過');
} finally {
  await kit.stop();
}
