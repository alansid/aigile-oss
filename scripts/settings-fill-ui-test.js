// 畫面測試：專案設定頁撐滿主畫面（標題列左右貼齊、左側分類底色到底、不超出），375 不變
// 用法：node scripts/settings-fill-ui-test.js（截圖：SETTINGS_FILL_SHOTS=資料夾）
import './test-home.mjs';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { startKit, findBrowser, until, sleep } from './browser-kit.js';

if (!findBrowser()) { console.log('settings-fill-ui-test：略過（找不到 Chrome／Edge）'); process.exit(0); }
const kit = await startKit('setfill');
try {
  const join = async (name, role) => (await kit.call(null, '/api/join', 'POST', { name, role })).body;
  const owner = await join('SetAdmin', 'PO'), viewer = await join('SetViewer', 'UX');
  const project = (await kit.call(owner.token, '/api/projects')).body.items.find(p => !p.archived);
  await kit.call(owner.token, '/api/participants/' + viewer.participant.participantId + '/projects', 'PUT', { projects: [project.id] });
  const root = '/p/' + encodeURIComponent(project.slug);
  const { js, login, cdp } = await kit.browser(1650, 900);
  const size = (w, h) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
  const shot = async name => {
    if (!process.env.SETTINGS_FILL_SHOTS) return;
    fs.mkdirSync(process.env.SETTINGS_FILL_SHOTS, { recursive: true });
    await sleep(300);
    const { result } = await cdp('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(process.env.SETTINGS_FILL_SHOTS, name + '.png'), Buffer.from(result.data, 'base64'));
  };
  const SECTIONS = ['basics', 'repositories', 'membership', 'roles', 'workflow', 'review', 'templates', 'models', 'knowledge'];
  const geo = () => js(`JSON.stringify((() => {
    const r = s => { const x = document.querySelector(s).getBoundingClientRect(); return { l: x.left, r: x.right, t: x.top, b: x.bottom }; };
    const p = document.querySelector('#page-work'), st = getComputedStyle(p), pr = p.getBoundingClientRect(), c = r('.settings-content');
    const inner = { l: pr.left + parseFloat(st.paddingLeft), r: pr.left + p.clientWidth - parseFloat(st.paddingRight), b: pr.bottom - parseFloat(st.paddingBottom) };
    const out = [...document.querySelectorAll('.settings-content *')].filter(e => e.offsetParent && !e.closest('[class*="scroll"], .tbl-wrap') && e.getBoundingClientRect().right > c.r + 1).slice(0, 3).map(e => e.tagName + '.' + e.className);
    return { head: r('.project-settings-header'), nav: r('.settings-nav'), content: c, inner, scroll: p.scrollTop, out, wide: document.documentElement.scrollWidth > innerWidth || p.scrollWidth > p.clientWidth + 1 };
  })())`).then(JSON.parse);
  const near = (a, b, label) => assert.ok(Math.abs(a - b) <= 1, `${label}：${a} ≠ ${b}`);

  for (const [who, token] of [['owner', owner.token], ['viewer', viewer.token]]) {
    for (const [w, h] of [[1280, 800], [1650, 900], [1920, 1080]]) {
      await size(w, h);
      for (const s of SECTIONS) {
        await login(token, root + '/settings/' + s);
        await until(() => js('!!document.querySelector(".settings-panel")?.textContent.trim()'), 10000, s);
        await sleep(120);
        const g = await geo(), L = `${who} ${w} ${s} `;
        near(g.head.l, g.inner.l, L + '標題列左邊貼齊'); near(g.head.r, g.inner.r, L + '標題列右邊貼齊');
        near(g.nav.l, g.inner.l, L + '左側分類左邊貼齊'); near(g.content.r, g.inner.r, L + '內容右邊貼齊');
        assert.ok(g.nav.b >= g.inner.b - 1, L + `左側分類底色到底：${g.nav.b} < ${g.inner.b}`);
        assert.ok(g.nav.r <= g.content.l, L + '不重疊');
        assert.deepEqual(g.out, [], L + '內容沒超出');
        assert.equal(g.wide, false, L + '沒有橫向捲動');
        if (who === 'owner' || s === 'basics') await shot(`${who}-${w}-${s}`);
      }
    }
  }
  // 邊距跟文件頁一樣
  await size(1650, 900);
  await login(owner.token, root + '/files');
  await until(() => js('document.querySelector("#page-work")?.children.length > 0 && !document.querySelector(".project-settings")'), 10000, '文件頁');
  const pad = await js('getComputedStyle(document.querySelector("#page-work")).paddingLeft');
  assert.equal(pad, '16px', '文件頁邊距');
  // 儲存列
  await login(owner.token, root + '/settings/basics');
  await until(() => js('!!document.querySelector(".settings-panel textarea")'), 10000, '基本資料');
  await js('const x = document.querySelector(".settings-panel textarea"); x.value = "說明"; x.dispatchEvent(new Event("input", { bubbles: true })); true');
  await until(() => js('!document.querySelector("#project-settings-save").hidden'), 5000, '儲存列');
  assert.ok(await js('(() => { const b = document.querySelector("#project-settings-save").getBoundingClientRect(); return b.bottom <= innerHeight && b.left >= document.querySelector(".settings-nav").getBoundingClientRect().right; })()'), '儲存列在畫面內、不壓到左側分類');
  await shot('owner-1650-save');
  // 英文
  await js("localStorage.setItem('aigile-lang', 'en'); true");
  for (const s of SECTIONS) {
    await login(viewer.token, root + '/settings/' + s);
    await until(() => js('!!document.querySelector(".settings-panel")?.textContent.trim() && document.documentElement.lang === "en"'), 10000, 'en ' + s);
    await sleep(120);
    const g = await geo();
    near(g.head.r, g.inner.r, 'en ' + s + ' 標題列右邊貼齊'); assert.deepEqual(g.out, [], 'en ' + s + ' 內容沒超出'); assert.equal(g.wide, false, 'en ' + s + ' 沒有橫向捲動');
  }
  await shot('en-1650');
  await js("localStorage.setItem('aigile-lang', 'zh'); true");
  // 375：分類整頁、內容整頁，跟原本一樣
  await size(375, 812);
  await login(viewer.token, root + '/settings');
  await until(() => js('!!document.querySelector(".settings-nav")'), 10000, '375');
  assert.equal(await js('getComputedStyle(document.querySelector(".project-settings")).display'), 'block');
  assert.equal(await js('document.documentElement.scrollWidth <= innerWidth'), true, '375 沒有橫向捲動');
  await shot('viewer-375');
  console.log('settings-fill-ui-test：全部通過');
} catch (e) {
  console.error('settings-fill-ui-test 失敗：', e.message);
  process.exitCode = 1;
} finally {
  await kit.stop();
}
