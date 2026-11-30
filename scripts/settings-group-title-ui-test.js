// 畫面測試：設定左側選單的分組標題——管理員設定、專案設定同一套樣式
// 標題深色粗體、比選項醒目；第二組起上方細線（線上 4px、線下 12px）；手機 14px、不加線；淺色深色對比都到 4.5；選項不動
// 用法：node scripts/settings-group-title-ui-test.js（截圖：GROUP_TITLE_SHOTS=資料夾）
import './test-home.mjs';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { startKit, findBrowser, until, sleep } from './browser-kit.js';

if (!findBrowser()) { console.log('settings-group-title-ui-test：略過（找不到 Chrome／Edge）'); process.exit(0); }
const kit = await startKit('gtitle');
try {
  const owner = (await kit.call(null, '/api/join', 'POST', { name: 'SetAdmin', role: 'PO' })).body;
  const project = (await kit.call(owner.token, '/api/projects')).body.items.find(p => !p.archived);
  const root = '/p/' + encodeURIComponent(project.slug);
  const { js, login, cdp } = await kit.browser(1280, 800);
  const size = (w, h) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
  const shot = async name => { if (!process.env.GROUP_TITLE_SHOTS) return; fs.mkdirSync(process.env.GROUP_TITLE_SHOTS, { recursive: true }); await sleep(300); fs.writeFileSync(path.join(process.env.GROUP_TITLE_SHOTS, name + '.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); };
  const info = (group, label, item) => js(`JSON.stringify((() => {
    const gs = [...document.querySelectorAll('${group}')].filter(g => g.offsetParent), ls = gs.map(g => g.querySelector('${label}'));
    const rgb = c => { const x = document.createElement('canvas').getContext('2d'); x.fillStyle = c; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data]; };
    const bg = e => { for (; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c[3] === 255) return c; } return [255, 255, 255]; };
    const lum = c => { const f = c.slice(0, 3).map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * f[0] + .7152 * f[1] + .0722 * f[2]; };
    const ratio = e => { const a = lum(rgb(getComputedStyle(e).color)), b = lum(bg(e)); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05); };
    const it = [...document.querySelectorAll('${item}')].find(x => x.offsetParent), st = getComputedStyle(it);
    return { n: gs.length, size: [...new Set(ls.map(l => getComputedStyle(l).fontSize))], weight: [...new Set(ls.map(l => getComputedStyle(l).fontWeight))], contrast: Math.min(...ls.map(ratio)),
      line: gs.map(g => parseFloat(getComputedStyle(g).borderTopWidth)), pad: gs.map(g => parseFloat(getComputedStyle(g).paddingTop)),
      above: gs.slice(1).map((g, i) => Math.round(g.getBoundingClientRect().top - gs[i].getBoundingClientRect().bottom)), item: [st.fontSize, st.minHeight], x: document.documentElement.scrollWidth > innerWidth + 1 };
  })())`).then(JSON.parse);
  const theme = t => js(`document.documentElement.setAttribute('data-theme', '${t}'); true`);
  const settings = ['.settings-nav section', 'h3', '.settings-nav a'], admin = ['.adm-group', '.adm-group-label', '.adm-li'];

  await size(1280, 800);
  for (const t of ['light', 'dark']) {
    await login(owner.token, root + '/settings/basics');
    await until(() => js("document.querySelectorAll('.settings-nav section').length > 2"), 10000, '專案設定');
    await theme(t); await sleep(250);
    const a = await info(...settings);
    await shot(`1280-專案設定-${t}`);
    await login(owner.token, '/admin');
    if (!(await js("location.pathname.startsWith('/admin') && !!document.querySelector('.adm-group')"))) await until(() => js("!!document.querySelector('.adm-group')"), 10000, '管理員設定');
    await theme(t); await sleep(250);
    const b = await info(...admin);
    await shot(`1280-管理員設定-${t}`);
    for (const [name, x] of [['專案設定', a], ['管理員設定', b]]) {
      assert.ok(x.n > 2, name + ' 有分組');
      assert.deepEqual([x.size, x.weight], [['13px'], ['700']], `${name} ${t} 標題樣式：${JSON.stringify(x)}`);
      assert.ok(x.contrast >= 7, `${name} ${t} 對比：${x.contrast}`);
      assert.deepEqual(x.line, [0, ...Array(x.n - 1).fill(1)], `${name} 第二組起有線`);
      assert.ok(x.pad.slice(1).every(v => v === 12) && x.above.every(v => v === 4), `${name} 線上 4、線下 12：${JSON.stringify(x)}`);
      assert.equal(x.x, false);
    }
    assert.equal(a.item[1], '38px', '專案設定選項不動'); assert.deepEqual(b.item, ['14px', '36px'], '管理員選項不動');
  }
  await js("localStorage.setItem('aigile-lang', 'en'); true");
  await login(owner.token, '/admin');
  await until(() => js("document.documentElement.lang === 'en' && !!document.querySelector('.adm-group')"), 10000, '英文管理員設定');
  await theme('light');
  assert.equal((await info(...admin)).x, false, '英文不跑版');
  assert.equal(await js("document.querySelector('[data-adm=\"roles\"] .adm-t').textContent.trim()"), 'Roles', '英文選單用複數');
  await shot('1280-管理員設定-en');
  await js("localStorage.setItem('aigile-lang', 'zh'); true");
  await size(375, 800);
  await login(owner.token, root + '/settings');
  await until(() => js("document.querySelectorAll('.settings-nav section').length > 2"), 10000, '手機專案設定');
  await theme('light');
  const m = await info(...settings);
  assert.deepEqual([m.size, m.weight, m.x], [['14px'], ['700'], false], '手機標題 14px');
  assert.ok(m.line.every(v => v === 0) && m.above.every(v => v === 14), '手機不加線、間距照舊：' + JSON.stringify(m));
  await shot('375-專案設定');
  await login(owner.token, '/admin');
  await until(() => js("!!document.querySelector('.adm-group')"), 10000, '手機管理員設定');
  await theme('light');
  const n = await info(...admin);
  assert.deepEqual([n.size, n.x], [['14px'], false], '手機管理員標題 14px'); assert.ok(n.line.every(v => v === 0), '手機管理員不加線');
  await shot('375-管理員設定');
  console.log('settings-group-title-ui-test：全部通過');
} catch (e) {
  console.error('settings-group-title-ui-test 失敗：', e.message);
  process.exitCode = 1;
} finally {
  await kit.stop();
}
