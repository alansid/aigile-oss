// 畫面測試：同名同系統重複的電腦
// A. 「哪台電腦」：不在線又有別筆較新的，放到下面「舊的電腦」；名稱不同或只有一筆的不算舊；選單寫最後在線、不被切掉；資料夾只列選到的那台
// B. 我的電腦：舊的收合、寫最後在線；一次移除先列清單、可以不勾；在線的、沒勾的留著；按下去前剛上線的不移除
// C. 1280／375 不橫向捲動。滑鼠真的點。用法：node scripts/old-computers-ui-test.js（截圖：OLD_COMPUTERS_SHOTS=資料夾）
import './test-home.mjs';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { startKit, findBrowser, until, sleep } from './browser-kit.js';

if (!findBrowser()) { console.log('old-computers-ui-test：略過（找不到 Chrome／Edge）'); process.exit(0); }
const kit = await startKit('oldcomp');
try {
  const { call, sql } = kit;
  const ok = async (token, route, method, body) => { const r = await call(token, route, method, body); assert.ok(r.status < 300, route + '：' + r.status + ' ' + (r.body?.error?.message || '')); return r.body; };
  const owner = await ok(null, '/api/join', 'POST', { name: 'Owner', role: 'PO' });
  const ai = await ok(owner.token, '/api/my-ais', 'POST', { projects: ['預設專案'], roleKey: 'PG', role: 'PG', name: 'DemoOne', duties: 't', style: 't', autonomy: 't', mustConfirm: 't', handoff: 't' });
  const ai2 = await ok(owner.token, '/api/my-ais', 'POST', { projects: ['預設專案'], roleKey: 'PG', role: 'PG', name: 'DemoTwo', duties: 't', style: 't', autonomy: 't', mustConfirm: 't', handoff: 't' });
  const pair = async (name, workspace) => { const { otp } = await ok(owner.token, '/api/launcher/otp', 'POST'); return ok(null, '/api/launcher/pair', 'POST', { otp, name, platform: 'win32', workspace }); };
  const day = 86400000;
  const old1 = await pair('DESKTOP-A', 'D:/old/one'), old2 = await pair('DESKTOP-A', 'D:/old/two'), office = await pair('OFFICE-B', 'D:/office'), now = await pair('DESKTOP-A', 'D:/now/work');
  const seen = (id, ms) => sql('UPDATE launchers SET last_seen_at = ? WHERE id = ?', ms, id);
  seen(old1.launcherId, Date.now() - 6 * day); seen(old2.launcherId, Date.now() - 4 * day); seen(office.launcherId, Date.now() - 3 * day);
  const online = () => ok(now.token, '/api/launcher/poll');
  const bind = id => sql('INSERT INTO launcher_regs (launcher_id, ai_id, agent, folder, tool, updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT (launcher_id, ai_id) DO UPDATE SET agent = excluded.agent, folder = excluded.folder, tool = excluded.tool, updated_at = excluded.updated_at', id, ai2.participantId, 'PG_X', 'D:/old/one', 'claude', Date.now());
  await online();

  const { js, login, cdp } = await kit.browser(1280, 900);
  const J = async code => JSON.parse(await js(`JSON.stringify(${code})`));
  const size = (w, h) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 });
  const shot = async name => { if (!process.env.OLD_COMPUTERS_SHOTS) return; fs.mkdirSync(process.env.OLD_COMPUTERS_SHOTS, { recursive: true }); await sleep(300); fs.writeFileSync(path.join(process.env.OLD_COMPUTERS_SHOTS, name + '.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); };
  const click = async (expr, label) => {
    await until(() => js(`!!(${expr})`), 8000, label);
    const p = await J(`(() => { const x = ${expr}; x.scrollIntoView({ block: 'center' }); const r = x.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
    await sleep(150);
  };
  const D = '.ma-launch-dialog', hscroll = () => js('document.documentElement.scrollWidth > innerWidth + 1');
  // 英文介面
  await login(owner.token, '/my-ai');
  await js("localStorage.setItem('aigile-lang', 'en'); location.reload(); true"); await sleep(800);
  await click(`document.querySelector('[data-ma="${ai.participantId}"] .ma-more')`, 'menu'); await click("document.querySelector('.ma-menu [data-act=\"local-change\"]')", 'launch');
  await until(() => js("!!document.querySelector('.ma-launch-dialog[open]') && document.documentElement.lang === 'en'"), 8000, '英文視窗');
  await click("document.querySelector('.ma-launch-dialog [name=device]').closest('.ui-sel').querySelector('.ui-sel-btn')", 'device');
  assert.ok(!/[一-鿿]/.test(await js("document.querySelector('#ui-sel-menu').innerText")), '英文選單沒有中文：' + await js("document.querySelector('#ui-sel-menu').innerText"));
  await shot('1280-en-哪台電腦');
  await js("document.querySelector('.ma-launch-dialog').close(); true");
  await click("document.querySelector('.ma-devices [data-manage]')", 'manage');
  await click("document.querySelector('.ma-old summary')", 'open'); await click("document.querySelector('[data-remove-old]')", 'remove');
  await until(() => js("!!document.querySelector('.ma-remove-old[open]')"), 8000, 'list'); await sleep(300);
  assert.ok(!/[一-鿿]/.test(await js("document.querySelector('.ma-remove-old').innerText")), '英文清單沒有中文：' + await js("document.querySelector('.ma-remove-old').innerText"));
  await shot('1280-en-移除清單');
  await js("document.querySelector('.ma-remove-old').close(); localStorage.setItem('aigile-lang', 'zh'); true");
  for (const [w, h] of [[1280, 900], [375, 800]]) {
    await size(w, h); await online();
    await login(owner.token, '/my-ai');
    // A 哪台電腦
    await click(`document.querySelector('[data-ma="${ai.participantId}"] .ma-more')`, '⋯'); await click("document.querySelector('.ma-menu [data-act=\"local-change\"]')", '換電腦或資料夾');
    await until(() => js(`!!document.querySelector('${D}[open]')`), 8000, '視窗');
    const opts = await J(`[...document.querySelectorAll('${D} [name=device] option')].map(o => [o.value, o.textContent, o.parentElement.tagName])`);
    assert.deepEqual(opts.map(o => [o[0], o[2]]), [[now.launcherId, 'SELECT'], [office.launcherId, 'SELECT'], ['', 'SELECT'], [old2.launcherId, 'OPTGROUP'], [old1.launcherId, 'OPTGROUP']], `A ${w} 舊的在下面一組：${JSON.stringify(opts)}`);
    assert.match(opts[0][1], /DESKTOP-A · Windows · 在線$/); assert.match(opts[1][1], /OFFICE-B · Windows · 離線 · 最後在線 \d+\/\d+ \d\d:\d\d$/);
    assert.equal(await js(`document.querySelector('${D} [name=device]').value`), now.launcherId, `A ${w} 先選在線的`);
    assert.deepEqual(await J(`[...document.querySelectorAll('${D} [name=folder] option')].map(o => o.value)`), ['D:/now/work'], `A ${w} 資料夾只列這台的`);
    await click(`document.querySelector('${D} [name=device]').closest('.ui-sel').querySelector('.ui-sel-btn')`, '哪台電腦');
    const m = await J("(() => { const r = document.querySelector('#ui-sel-menu').getBoundingClientRect(); return { grp: document.querySelector('#ui-sel-menu .ui-sel-grp')?.textContent || '', cut: [...document.querySelectorAll('#ui-sel-menu .ui-sel-opt-t')].filter(x => x.scrollWidth > x.clientWidth + 1).length, inside: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight }; })()");
    assert.match(m.grp, /舊的電腦/); assert.ok(m.inside, `A ${w} 選單在畫面內`);
    if (w === 1280) assert.equal(m.cut, 0, 'A 選單字不被切掉');
    await shot(`${w}-哪台電腦`);
    await click("[...document.querySelectorAll('#ui-sel-menu .ui-sel-opt')].find(b => b.textContent.includes('OFFICE-B'))", 'OFFICE-B');
    assert.deepEqual(await J(`[...document.querySelectorAll('${D} [name=folder] option')].map(o => o.value)`), ['D:/office'], `A ${w} 換電腦資料夾跟著換`);
    await js(`document.querySelector('${D}').close(); true`);
    // B 我的電腦
    await click("document.querySelector('.ma-devices [data-manage]')", '管理');
    const list = await J("({ top: [...document.querySelectorAll('[data-device-list] > .ma-computer b')].map(x => x.textContent), old: document.querySelector('.ma-old summary').textContent, open: document.querySelector('.ma-old').open, n: document.querySelectorAll('.ma-old .ma-computer').length })");
    assert.deepEqual(list.top.filter(t => /DESKTOP|OFFICE/.test(t)), ['DESKTOP-A', 'OFFICE-B'], `B ${w} 上面只列現在的`);
    assert.ok(/2/.test(list.old) && !list.open && list.n === 2, `B ${w} 舊的收合：${JSON.stringify(list)}`);
    await click("document.querySelector('.ma-old summary')", '展開');
    assert.ok(!(await hscroll()), `C ${w} 不橫向捲動`);
    await shot(`${w}-我的電腦`);
    await click("document.querySelector('[data-remove-old]')", '移除舊的');
    await until(() => js("!!document.querySelector('.ma-remove-old[open]')"), 8000, '清單');
    const rows = await J("[...document.querySelectorAll('.ma-old-row')].map(r => [r.querySelector('input').value, r.innerText.replace(/\\s+/g, ' ')])");
    assert.deepEqual(rows.map(r => r[0]).sort(), [old1.launcherId, old2.launcherId].sort(), `B ${w} 只列舊的兩台`);
    assert.ok(rows.some(r => /資料夾 two · 沒有 AI 在用/.test(r[1])), JSON.stringify(rows));
    assert.ok(rows.some(r => /two/.test(r[1])) && rows.every(r => /最後在線/.test(r[1])), JSON.stringify(rows));
    await shot(`${w}-移除清單`);
    if (w === 1280) { await click("document.querySelector('.ma-remove-old [data-cancel]')", '取消'); assert.equal((await ok(owner.token, '/api/launcher')).launchers.length, 4, 'B 取消不動'); continue; }
    // 綁著 AI 的預設不勾、寫明
    await js("document.querySelector('.ma-remove-old').close(); true");
    bind(old1.launcherId);
    await login(owner.token, '/my-ai');
    await click("document.querySelector('.ma-devices [data-manage]')", '管理'); await click("document.querySelector('.ma-old summary')", '展開'); await click("document.querySelector('[data-remove-old]')", '移除舊的');
    await until(() => js("!!document.querySelector('.ma-remove-old[open]')"), 8000, '清單');
    const b = await J(`(() => { const i = document.querySelector('.ma-old-row input[value="${old1.launcherId}"]'); return [i.checked, i.closest('label').innerText.replace(/\s+/g, ' ')]; })()`);
    assert.ok(b[0] === false && /還有 AI 綁在這台：DemoTwo/.test(b[1]), JSON.stringify(b));
    await shot('375-綁著AI');
    await js(`document.querySelector('.ma-old-row input[value="${old1.launcherId}"]').click(); true`);
    // 不勾 old2；按下去前 old1 剛上線 → 兩台都留著
    await ok(old1.token, '/api/launcher/poll');
    await js(`document.querySelector('.ma-old-row input[value="${old2.launcherId}"]').click(); true`);
    assert.match(await js("document.querySelector('.ma-remove-old [type=submit]').textContent"), /移除 1 台/);
    await click("document.querySelector('.ma-remove-old [type=submit]')", '移除');
    await until(() => js("!document.querySelector('.ma-remove-old')"), 8000, '關掉');
    assert.equal((await ok(owner.token, '/api/launcher')).launchers.length, 4, 'B 剛上線的不移除');
    // 再來一次：old1 又離線 → 兩台都移除，在線的與 OFFICE-B 留著
    seen(old1.launcherId, Date.now() - 6 * day); await online();
    sql('DELETE FROM launcher_regs WHERE launcher_id = ?', old1.launcherId);
    await login(owner.token, '/my-ai');
    await click("document.querySelector('.ma-devices [data-manage]')", '管理');
    await click("document.querySelector('.ma-old summary')", '展開');
    await click("document.querySelector('[data-remove-old]')", '移除舊的');
    await until(() => js("!!document.querySelector('.ma-remove-old[open]')"), 8000, '清單');
    await click("document.querySelector('.ma-remove-old [type=submit]')", '移除');
    await until(() => js("!document.querySelector('.ma-remove-old')"), 8000, '關掉');
    const left = (await ok(owner.token, '/api/launcher')).launchers;
    assert.deepEqual(left.map(c => c.id).sort(), [now.launcherId, office.launcherId].sort(), 'B 只移除舊的');
    assert.ok(left.find(c => c.id === now.launcherId).online, 'B 在線的那台還在線');
    await until(() => js("!document.querySelector('.ma-old')"), 5000, '沒有舊的就不顯示');
  }
  console.log('old-computers-ui-test：全部通過');
} catch (e) {
  console.error('old-computers-ui-test 失敗：', e.message);
  process.exitCode = 1;
} finally {
  await kit.stop();
}
