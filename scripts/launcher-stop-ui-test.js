// 畫面：執行中「停止…」→ 小框 → 停止中倒數 → 2 分鐘沒收完問人 → 停好；電腦離線排著與取消；舊版啟動器開的停不了；⋯ 選單停止與停用分開
// 1280／375 滑鼠真的點。用法：node scripts/launcher-stop-ui-test.js（截圖：SHOTS_DIR=資料夾）
import './test-home.mjs';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { startKit, findBrowser, until, sleep } from './browser-kit.js';

if (!findBrowser()) { console.log('launcher-stop-ui-test：略過（找不到 Chrome／Edge）'); process.exit(0); }
const kit = await startKit('p549ui');
try {
  const { call, sql } = kit;
  const ok = async (token, route, method, body) => { const r = await call(token, route, method, body); assert.ok(r.status < 300, route + '：' + r.status + ' ' + (r.body?.error?.message || '')); return r.body; };
  const owner = await ok(null, '/api/join', 'POST', { name: 'Owner', role: 'PO' });
  const ai = await ok(owner.token, '/api/my-ais', 'POST', { projects: ['預設專案'], roleKey: 'PG', role: '程式開發', name: 'codex-開發-商店', duties: 't', style: 't', autonomy: 't', mustConfirm: 't', handoff: 't' });
  const id = ai.participantId, key = 'a'.repeat(64);
  const { otp } = await ok(owner.token, '/api/launcher/otp', 'POST');
  const pc = await ok(null, '/api/launcher/pair', 'POST', { otp, name: '小明的筆電', platform: 'win32', workspace: 'D:/shop' });
  sql('INSERT INTO launcher_regs (launcher_id, ai_id, agent, folder, tool, updated_at) VALUES (?,?,?,?,?,?)', pc.launcherId, id, 'PG_X', 'D:/shop', 'codex', Date.now());
  let n = 0;
  const open = async (k = key) => {
    const job = 'ljob_u' + (++n), at = Date.now() - 2 * 3600_000 + n;
    sql("INSERT INTO launcher_jobs (id, owner_id, ai_id, launcher_id, agent, folder, tool, status, created_at, updated_at, setup_claimed_at) VALUES (?,(SELECT owner_id FROM participants WHERE id = ?),?,?,'PG_X','D:/shop','codex','opened',?,?,?)", job, id, id, pc.launcherId, at, at, at);
    if (k) await session(job);
    return job;
  };
  const session = (job, closed = false) => call(pc.token, `/api/launcher/jobs/${job}/session`, 'POST', { key, closed });
  const online = () => ok(pc.token, '/api/launcher/poll');
  const offline = () => sql('UPDATE launchers SET last_seen_at = ? WHERE id = ?', Date.now() - 600_000, pc.launcherId);

  const { js, login, cdp } = await kit.browser(1280, 900);
  const J = async code => JSON.parse(await js(`JSON.stringify(${code})`));
  const size = (w, h) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 });
  const shots = process.env.SHOTS_DIR;
  const shot = async name => { if (!shots) return; fs.mkdirSync(shots, { recursive: true }); await sleep(250); fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); };
  const click = async (expr, label) => {
    await until(() => js(`!!(${expr})`), 8000, label);
    const p = await J(`(() => { const x = ${expr}; x.scrollIntoView({ block: 'center' }); const r = x.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
    await sleep(200);
  };
  const row = `[data-ma="${id}"]`, q = sel => `document.querySelector('${row} ${sel}')`;
  const main = () => js(`${q('.ma-row .ma-right > .btn:not(.ma-more)')}.textContent.replace(/\\s+/g, ' ')`);
  const bar = () => js(`${q('.ma-stop')}?.textContent.replace(/\\s+/g, ' ') || ''`);
  const go = async () => { await login(owner.token, '/my-ai'); await until(() => js(`!!${q('.ma-row')}`), 10000, '我的 AI'); };
  const fits = async label => assert.ok(!(await js('document.documentElement.scrollWidth > innerWidth + 1')), label + ' 不橫向捲動');
  const byText = (sel, t) => `[...document.querySelectorAll('${sel}')].find(b => b.textContent.trim() === '${t}')`;

  for (const [w, h] of [[1280, 900], [375, 800]]) {
    await size(w, h); await online();
    sql("DELETE FROM launcher_jobs");
    // 1 執行中
    let job = await open();
    await go();
    const status = async (st, n, label) => assert.deepEqual([await js(`${q('.ma-st')}.textContent`), (await js(`document.querySelector('#ma-sum').textContent`)).match(/([0-9]+) 在線/)[1]], [st, n], label);
    assert.equal(await main(), '停止…', `1 ${w}`); assert.equal(await bar(), ''); await status('在線', '1', `1 ${w} 視窗連著＝在線`);
    await fits(`1 ${w}`); await shot(`${w}-1執行中`);
    // 8 ⋯ 選單
    await click(q('.ma-more'), '⋯');
    const menu = await J(`[...document.querySelector('.ma-menu').children].map(e => e.tagName === 'HR' ? '|' : e.textContent)`);
    const at = x => menu.findIndex(t => t.startsWith(x));
    assert.ok(at('停止視窗') > at('常用') && at('停止視窗') < at('停用與刪除') && at('停用這隻 AI') > at('停用與刪除'), `8 ${w} ${menu}`);
    assert.ok(menu[at('停止視窗')].includes('關掉正在跑的視窗') && menu[at('停用這隻 AI')].includes('Token 失效'));
    await fits(`8 ${w}`); await shot(`${w}-8選單`);
    // 2 小框（從選單開也是同一個）
    await click(byText('.ma-menu .ma-mi-l', '停止視窗'), '停止視窗');
    await until(() => js(`!!document.querySelector('.ma-stop-dialog[open]')`), 5000, '小框');
    const d = await js(`document.querySelector('.ma-stop-dialog').textContent`);
    for (const k of ['停止這個視窗？', '最多等 2 分鐘', '重開機不會自己起來', '立刻關（不等收尾）', '取消']) assert.ok(d.includes(k), `2 ${w} ${k}`);
    await shot(`${w}-2小框`);
    await click(byText('.ma-stop-dialog button', '取消'), '取消');
    assert.equal(await main(), '停止…', `2 ${w} 取消不動`);
    // 3 停止中（倒數）
    await click(q('.ma-row [data-act="stop"]'), '停止…');
    await click(byText('.ma-stop-dialog button', '停止'), '停止');
    await until(async () => /^停止中…/.test(await main()), 8000, '停止中');
    await session(job);
    await until(async () => /^停止中… [01]:\d\d$/.test(await main()), 12000, '倒數');
    await status('在線', '1', `3 ${w}`);
    const t1 = await main(); await sleep(2100); assert.notEqual(await main(), t1, `3 ${w} 倒數在動`);
    assert.match(await bar(), /正在收尾：存進度中… 還沒收完會在 2 分鐘時問你立刻關/);
    await fits(`3 ${w}`); await shot(`${w}-3停止中`);
    // 4 沒收完
    sql('UPDATE launcher_jobs SET wrap_until = ? WHERE id = ?', Date.now() + 1500, job);
    await until(async () => /2 分鐘內沒收完/.test(await bar()), 12000, '沒收完');
    await fits(`4 ${w}`); await shot(`${w}-4沒收完`);
    assert.equal((await session(job)).body.stop, false, `4 ${w} 不自動強關`);
    await click(byText(`${row} .ma-stop button`, '再等 2 分鐘'), '再等');
    await until(async () => /正在收尾/.test(await bar()), 8000, '再等 2 分鐘');
    // 立刻關要再確認；取消不動
    await click(byText(`${row} .ma-stop button`, '立刻關'), '立刻關');
    await until(() => js(`!!document.querySelector('[data-ok]')`), 5000, '確認');
    await shot(`${w}-3立刻關確認`);
    await click("[...document.querySelectorAll('button')].filter(b => b.textContent.trim() === '取消' && b.getClientRects().length).at(-1)", '取消');
    await until(() => js(`!document.querySelector('[data-ok]')`), 5000, '確認關掉');
    assert.equal((await session(job)).body.stop, false, `3 ${w} 沒確認不關`);
    // 7 停好
    await ok(ai.token, '/api/me/state', 'PATCH', { currentTask: { title: 'x' + w } });
    await ok(ai.token, '/api/dm', 'POST', { text: '[收尾完成] 好了', requestId: 'f' + w });
    assert.equal((await session(job)).body.stop, true); await session(job, true);
    await until(async () => /已停止 · 今天 \d\d:\d\d · 收尾完成，進度已存。/.test(await bar()), 12000, '停好');
    assert.equal(await main(), '啟動', `7 ${w}`); await status('已停止', '0', `7 ${w} 停好不算在線`);
    await fits(`7 ${w}`); await shot(`${w}-7停好了`);
    // 5 離線：按停止… → 黃條 → 連上就停止 → 可取消
    job = await open(); offline(); await go();
    assert.equal(await main(), '停止…', `5 ${w}`); await status('離線', '0', `5 ${w} 啟動器斷了＝離線`);
    await click(q('.ma-row [data-act="stop"]'), '停止…');
    assert.match(await bar(), /「小明的筆電」離線（可能沒開機、沒網路，或啟動器被關掉），停止會等它連上才送到。取消連上就停止/);
    await fits(`5 ${w}`); await shot(`${w}-5離線`);
    await click(byText(`${row} .ma-stop button`, '連上就停止'), '連上就停止');
    await until(async () => /已排著/.test(await bar()), 8000, '排著');
    assert.equal(await main(), '等連上就停'); await shot(`${w}-5離線-排著`);
    await click(byText(`${row} .ma-stop button`, '取消'), '取消');
    await until(async () => (await main()) === '停止…', 8000, '取消了'); assert.equal(await bar(), '');
    // 6 舊版啟動器開的
    sql('DELETE FROM launcher_jobs'); await online(); await open(null); await go();
    assert.ok(await js(`${q('.ma-row .ma-right > .btn')}.disabled && ${q('.ma-row .ma-right > .btn')}.title.includes('舊版啟動器')`), `6 ${w}`);
    await click(q('.ma-row .ma-nm b'), '展開');
    assert.match(await bar(), /舊版啟動器開的，網頁停不了。請到「小明的筆電」直接關掉視窗/);
    await fits(`6 ${w}`); await shot(`${w}-6舊版`);
    // 接入分頁也有停止
    sql('DELETE FROM launcher_jobs'); await open(); await go();
    await click(q('.ma-row .ma-nm b'), '展開'); await click(q('.ma-tabs [data-tab="conn"]'), '接入');
    assert.equal(await js(`${q('.ma-now [data-act="stop"]')}.textContent`), '停止…'); await fits(`接入 ${w}`); await shot(`${w}-接入分頁`);
  }
  console.log('launcher-stop-ui-test：全部通過');
} catch (e) {
  console.error('launcher-stop-ui-test 失敗：', e.message, (e.stack || '').match(/launcher-stop-ui-test\.js:\d+/)?.[0] || '');
  process.exitCode = 1;
} finally {
  await kit.stop();
}
