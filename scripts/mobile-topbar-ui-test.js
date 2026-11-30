// 畫面測試（真的瀏覽器）：手機上方列每頁同一組按鈕、同順序；375px 寬頭像不被擠出、不出現橫向捲動
// 修正前：總覽有「要你處理」、訊息有「收件匣＋私訊」、成員與權限都沒有；總覽與訊息頁太寬，頭像被切掉
// 需要 Chrome 或 Edge；找不到就略過。用法：node scripts/mobile-topbar-ui-test.js（設 SHOT_DIR 會把各頁截圖存進去）
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { startKit, findBrowser, until } from './browser-kit.js';

if (!findBrowser()) { console.log('mobile-topbar-ui-test：略過（找不到 Chrome／Edge）'); process.exit(0); }
const SHOT = process.env.SHOT_DIR || '';
const kit = await startKit('t1');
try {
  const boss = (await kit.call(null, '/api/join', 'POST', { name: '林志明', role: 'PO' })).body; // 管理員
  // 有自己的 AI 在平台＝專案裡能私訊；再塞幾則待處理，讓徽章出現
  await kit.call(boss.token, '/api/my-ais', 'POST', { projects: ['預設專案'], roleKey: 'PG', role: '程式開發', name: '程式助手', duties: 'x', style: 'x', autonomy: 'x', mustConfirm: 'x', handoff: 'x' });
  const { js, login, cdp } = await kit.browser();
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
  await login(boss.token);

  const KEY = `el => el.matches('.m-back') ? 'back' : el.matches('.mobile-title') ? 'title' : el.matches('[data-search-open]') ? 'search'
    : el.matches('.dm-top-btn') ? 'dm' : el.matches('#menu-btn') ? 'menu' : el.matches('.m-av') ? 'avatar' : (el.className || el.tagName)`;
  const look = () => js(`(() => {
    const key = ${KEY};
    const top = document.querySelector('.mobile-top');
    const vis = [...top.children].filter(el => getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0);
    const av = top.querySelector('.m-av').getBoundingClientRect();
    return { keys: vis.map(key), avRight: Math.round(av.right), avLeft: Math.round(av.left), vw: innerWidth,
      sw: document.documentElement.scrollWidth, topSw: top.scrollWidth, topCw: top.clientWidth };
  })()`);
  const go = async (url, ready) => {
    await js(`history.pushState(null, '', ${JSON.stringify(url)}); dispatchEvent(new PopStateEvent('popstate')); true`);
    await until(() => js(ready), 15000, url);
    await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  };
  const pages = [
    ['總覽', '/', "!!document.querySelector('body.at-hub #page-work .project-page')"],
    ['訊息', '/p/main/messages', "document.querySelector('#page-messages')?.hidden === false"],
    ['要你處理', '/p/main/inbox', "document.querySelector('#page-work .work-title h2')?.textContent === '要你處理'"],
    ['工作', '/p/main/work', "!!document.querySelector('#page-work #card-q')"],
    ['我的 AI', '/my-ai', "!!document.querySelector('#myai-pane > *')"],
  ];
  const seen = [];
  for (const [name, url, ready] of pages) {
    await go(url, ready);
    const r = await look();
    seen.push([name, r.keys.filter(k => k !== 'back').join(',')]);
    assert.ok(r.avLeft >= 0 && r.avRight <= r.vw, `${name}：頭像要整個在畫面裡（${r.avLeft}～${r.avRight}／${r.vw}）`);
    assert.ok(r.sw <= r.vw, `${name}：不能橫向捲動（內容寬 ${r.sw}／${r.vw}）`);
    assert.ok(r.topSw <= r.topCw, `${name}：上方列不能超出（${r.topSw}／${r.topCw}）`);
    if (SHOT) {
      const shot = await cdp('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 375, height: 300, scale: 1 } });
      fs.mkdirSync(SHOT, { recursive: true });
      fs.writeFileSync(path.join(SHOT, `t1-mobile-${pages.findIndex(p => p[1] === url)}.png`), Buffer.from(shot.result.data, 'base64'));
    }
  }
  // 訊息頁有自己的搜尋框（只搜這個專案的訊息），上方列不放全站 🔍；其他頁同一組同順序
  for (const [name, keys] of seen) assert.equal(keys, name === '訊息' ? 'title,dm,menu,avatar' : 'title,search,dm,menu,avatar', `${name}：上方列要是同一組同順序（${keys}）`);

  // 成員管理已移到獨立的管理員目錄，手機用頁內返回。
  await go('/admin/members', "!!document.querySelector('[data-adm-back]')");
  assert.equal(await js('location.pathname'), '/admin/members');
  assert.equal(await js('document.documentElement.scrollWidth <= innerWidth'), true);
  await js("document.querySelector('[data-adm-back]').click(); true");
  await until(() => js("!!document.querySelector('.adm-list [data-adm-group-back]')"), 5000, '管理員設定目錄');
  assert.equal(await js('document.documentElement.scrollWidth <= innerWidth'), true);


  // 成員管理已移到獨立的管理員目錄，手機用頁內返回。
  await go('/admin/members', "!!document.querySelector('[data-adm-back]')");
  assert.equal(await js('location.pathname'), '/admin/members');
  assert.equal(await js('document.documentElement.scrollWidth <= innerWidth'), true);
  await js("document.querySelector('[data-adm-back]').click(); true");
  await until(() => js("!!document.querySelector('.adm-list [data-adm-group-back]')"), 5000, '管理員設定目錄');
  assert.equal(await js('document.documentElement.scrollWidth <= innerWidth'), true);


  // 不在專案時私訊淡色，點了說明；專案裡可以開
  await go(pages[0][1], pages[0][2]);
  assert.equal(await js("document.querySelector('.dm-top-btn').classList.contains('off')"), true, '總覽的私訊淡色');
  await js("document.querySelector('.dm-top-btn').click(); true");
  await until(() => js("/先進入一個專案/.test(document.querySelector('#toast')?.textContent || '')"), 5000, '總覽點私訊有說明');
  await go(pages[1][1], pages[1][2]);
  assert.equal(await js("document.querySelector('.dm-top-btn').classList.contains('off')"), false, '專案裡私訊可用');

  // 各專案要你處理、本專案要你處理（原收件匣）都在選單裡；開源版沒有回報
  await js("document.querySelector('#menu-btn').click(); true");
  await until(() => js("!document.querySelector('#sheet').hidden"), 5000, '選單');
  const sheet = await js(`[...document.querySelectorAll('#sheet .sheet-panel > button')].filter(b => !b.hidden).map(b => b.textContent.trim().replace(/\\s+/g, ' '))`);
  assert.ok(sheet.some(t => t.startsWith('各專案要你處理')), '選單有各專案要你處理：' + sheet.join('｜'));
  assert.ok(sheet.some(t => /^要你處理/.test(t)), '選單有本專案要你處理（原收件匣）');
  assert.ok(!sheet.some(t => t.includes('回報') || t.includes('許願')), '選單沒有回報與許願');
  console.log('mobile-topbar-ui-test：全部通過');
} catch (e) {
  console.error('mobile-topbar-ui-test 失敗：', e.message);
  process.exitCode = 1;
} finally {
  await kit.stop();
}
