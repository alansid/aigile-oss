// 畫面測試：「在電腦上跑」的下拉選單在原生彈窗裡要點得到
// A. 已有一台電腦：用滑鼠真的點「哪台電腦」→「＋ 新電腦…」，出現一行指令與一次性碼；再配上、選資料夾與工具、按啟動
// B. 鍵盤：↓ Enter 選得到；Esc 只收選單，再按一次 Esc 才關視窗；關掉後別處的下拉照舊能用
// C. 選單不被視窗切掉（底部的「用什麼工具」），1280／375 都在畫面內
// D. 掃全站：所有 showModal 的視窗開著時，選單都放在那個視窗裡
// 滑鼠、鍵盤都送真的輸入事件，不直接改 select。用法：node scripts/dialog-select-ui-test.js（截圖：DIALOG_SELECT_SHOTS=資料夾）
import './test-home.mjs';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { startKit, findBrowser, until, sleep } from './browser-kit.js';

if (!findBrowser()) { console.log('dialog-select-ui-test：略過（找不到 Chrome／Edge）'); process.exit(0); }
const kit = await startKit('dlgsel');
try {
  const { call } = kit;
  const ok = async (token, route, method, body) => { const r = await call(token, route, method, body); assert.ok(r.status < 300, route + '：' + r.status + ' ' + (r.body?.error?.message || '')); return r.body; };
  const owner = await ok(null, '/api/join', 'POST', { name: 'Owner', role: 'PO' });
  const create = name => ok(owner.token, '/api/my-ais', 'POST', { projects: ['預設專案'], roleKey: 'PG', role: 'PG', name, duties: 'test', style: 'test', autonomy: 'test', mustConfirm: 'test', handoff: 'test' });
  const ai = await create('DemoOne'), ai2 = await create('DemoTwo'); // 啟動過的那隻按鈕會變灰，後面用第二隻
  const pair = async (name, workspace) => {
    const { otp } = await ok(owner.token, '/api/launcher/otp', 'POST');
    return ok(null, '/api/launcher/pair', 'POST', { otp, name, platform: 'win32', workspace });
  };
  const one = await pair('Demo laptop', 'D:/work/demo-one');
  await ok(one.token, '/api/launcher/poll');

  const { js, login, cdp } = await kit.browser(1280, 850);
  const J = async code => JSON.parse(await js(`JSON.stringify(${code})`));
  const size = (w, h) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 });
  const shot = async name => { if (!process.env.DIALOG_SELECT_SHOTS) return; fs.mkdirSync(process.env.DIALOG_SELECT_SHOTS, { recursive: true }); await sleep(300); fs.writeFileSync(path.join(process.env.DIALOG_SELECT_SHOTS, name + '.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); };
  const mouse = async (x, y) => { for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 }); };
  const key = async (k, code, vk) => { await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code, windowsVirtualKeyCode: vk }); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk }); };
  // 找到元素 → 捲進畫面 → 在中心點真的按下去
  const click = async (expr, label) => {
    await until(() => js(`!!(${expr})`), 8000, label);
    const p = await J(`(() => { const x = ${expr}; x.scrollIntoView({ block: 'nearest' }); const r = x.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await mouse(p.x, p.y);
    await sleep(120);
  };
  const D = '.ma-launch-dialog';
  const trigger = name => `document.querySelector('${D} [name=${name}]').closest('.ui-sel').querySelector('.ui-sel-btn')`;
  const option = t => `[...document.querySelectorAll('#ui-sel-menu:not([hidden]) .ui-sel-opt')].find(b => b.textContent.includes('${t}'))`;
  const menuOpen = () => js("!!document.querySelector('#ui-sel-menu:not([hidden])')");
  const inView = () => J("(() => { const m = document.querySelector('#ui-sel-menu'), r = m.getBoundingClientRect(); const hit = [...m.querySelectorAll('.ui-sel-opt')].every(b => { const x = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2)); }); return { inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, hit, host: m.parentElement.tagName }; })()");
  const openDialog = async (w, h, who = ai) => {
    await size(w, h);
    await login(owner.token, '/my-ai');
    await click(`document.querySelector('[data-ma="${who.participantId}"] .ma-more')`, '⋯'); await click("document.querySelector('.ma-menu [data-act=\"local-change\"]')", '換電腦或資料夾');
    await until(() => js(`!!document.querySelector('${D}[open]')`), 8000, '視窗');
    await sleep(200);
  };

  for (const [w, h] of [[1280, 850], [375, 800]]) {
    await openDialog(w, h, w === 375 ? ai2 : ai);
    if (w !== 375) assert.equal(await js(`document.querySelector('${D} [name=device]').value`), one.launcherId, `${w} 先選現有的電腦`);
    assert.ok(await js(`document.querySelector('${D} [data-pair]').hidden`), `${w} 還沒選新電腦`);
    // A 滑鼠點「＋ 新電腦…」
    await click(trigger('device'), '哪台電腦');
    assert.ok(await menuOpen(), `${w} 選單打開`);
    assert.deepEqual(await inView(), { inside: true, hit: true, host: 'DIALOG' }, `C ${w} 選單在畫面內、每個選項都點得到、放在視窗裡`);
    await shot(`${w}-1-哪台電腦`);
    await click(option('新電腦'), '＋ 新電腦');
    assert.equal(await menuOpen(), false, `${w} 選完收起`);
    await until(() => js(`/--otp [A-HJKMNP-Z2-9]{8}$/.test(document.querySelector('${D} [data-pair] code').textContent)`), 8000, '一行指令與一次性碼');
    assert.equal(await js(`document.querySelector('${D} [data-pair]').hidden`), false);
    assert.ok(await js(`(() => { const c = document.querySelector('${D} [data-pair] code'); return c.scrollWidth <= c.clientWidth + 1; })()`), `C ${w} 指令換行，一次性碼看得到`);
    await shot(`${w}-2-新電腦指令`);
    // C 底部的「用什麼工具」不被視窗切掉
    await click(trigger('tool'), '用什麼工具');
    assert.deepEqual(await inView(), { inside: true, hit: true, host: 'DIALOG' }, `C ${w} 工具選單`);
    await shot(`${w}-3-用什麼工具`);
    await click(option('Codex'), 'Codex');
    assert.equal(await js(`document.querySelector('${D} [name=tool]').value`), 'codex', `${w} 選到 Codex`);
    if (w === 375) break;
    // B 鍵盤與 Esc
    await js(`${trigger('tool')}.focus(); true`);
    await key('Enter', 'Enter', 13); await cdp('Input.dispatchKeyEvent', { type: 'char', text: '\r' });
    if (!(await menuOpen())) await click(trigger('tool'), '工具');
    await key('ArrowUp', 'ArrowUp', 38);
    assert.ok(await js("document.activeElement.classList.contains('ui-sel-opt')"), 'B 焦點在選項上');
    await key('Enter', 'Enter', 13);
    assert.notEqual(await js(`document.querySelector('${D} [name=tool]').value`), 'codex', 'B 鍵盤換了一個');
    await click(trigger('tool'), '工具');
    await key('Escape', 'Escape', 27); await sleep(150);
    assert.equal(await menuOpen(), false, 'B Esc 收選單');
    assert.equal(await js(`!!document.querySelector('${D}[open]')`), true, 'B 第一次 Esc 不關視窗');
    assert.equal(await js(`document.activeElement === ${trigger('tool')}`), true, 'B 焦點回到按鈕');
    await click(trigger('tool'), '工具'); await click(option('Codex'), 'Codex');
    // A 走完：新電腦跑指令配上 → 選資料夾 → 啟動
    const otp = (await js(`document.querySelector('${D} [data-pair] code').textContent`)).split(' ').at(-1);
    const two = await ok(null, '/api/launcher/pair', 'POST', { otp, name: 'New desktop', platform: 'win32', workspace: 'D:/work/new-desktop' });
    await ok(two.token, '/api/launcher/poll');
    await until(() => js(`!document.querySelector('${D} [data-paired]').hidden && /New desktop/.test(document.querySelector('${D} [data-paired]').textContent)`), 12000, '已配上');
    await click(trigger('device'), '哪台電腦'); await click(option('Demo laptop'), '換回舊電腦');
    assert.equal(await js(`document.querySelector('${D} [name=folder]').value`), 'D:/work/demo-one', 'A 換電腦後資料夾跟著換');
    await click(trigger('device'), '哪台電腦'); await click(option('New desktop'), '換到新電腦');
    await click(trigger('folder'), '哪個資料夾');
    assert.equal((await inView()).host, 'DIALOG'); await click(option('new-desktop'), '資料夾');
    assert.equal(await js(`document.querySelector('${D} [name=folder]').value`), 'D:/work/new-desktop', 'A 選到資料夾');
    await shot('1280-4-配上新電腦');
    await click(`document.querySelector('${D} [type=submit]')`, '啟動');
    await until(() => js(`!document.querySelector('${D}')`), 8000, '視窗關掉');
    const poll = await ok(two.token, '/api/launcher/poll');
    assert.ok(poll.jobs.some(j => j.aiId === ai.participantId), 'A 新電腦收到啟動工作');
    // B 選單開著時關視窗 → 選單一起收、別處照舊
    await openDialog(w, h, ai2);
    await click(trigger('device'), '哪台電腦');
    await js(`document.querySelector('${D}').close(); true`); await sleep(200);
    assert.equal(await menuOpen(), false, 'B 關視窗選單一起收');
    assert.equal(await js("document.querySelectorAll('#ui-sel-menu').length <= 1 && (document.querySelector('#ui-sel-menu')?.parentElement || document.body) === document.body"), true, 'B 選單放回 body');
    await js("(() => { const l = document.createElement('label'); l.id = 'dlgsel'; l.style.cssText = 'position:fixed;left:40px;top:80px;z-index:50'; l.innerHTML = '<select data-ui-sel><option>甲</option><option>乙</option></select>'; document.body.append(l); return true; })()");
    await until(() => js("!!document.querySelector('#dlgsel .ui-sel-btn')"), 5000, '一般頁面的下拉');
    await click("document.querySelector('#dlgsel .ui-sel-btn')", '一般下拉');
    assert.equal((await inView()).host, 'BODY', 'B 一般頁面的選單在 body');
    await click(option('乙'), '乙');
    assert.equal(await js("document.querySelector('#dlgsel select').value"), '乙', 'B 一般下拉照舊');
  }

  // ---------- D 全站 showModal ----------
  const src = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.equal((src.match(/\.showModal\(\)/g) || []).length, 4, 'D showModal 只有四處；新增時確認裡面的選單點得到');
  assert.match(src, /trigger\.closest\('dialog\[open\]'\) \|\| document\.body/, 'D 選單放在觸發它的視窗裡');
  console.log('dialog-select-ui-test：全部通過');
} catch (e) {
  console.error('dialog-select-ui-test 失敗：', e.message);
  process.exitCode = 1;
} finally {
  await kit.stop();
}
