// 強制停止：真的跑接入程式＋等待腳本，網頁按「強制停止」後兩支自己結束；不叫醒、恢復、舊版、重新接入、只有主人
// 用法：node scripts/force-stop-ui-test.js（截圖：FORCE_STOP_TEST_SHOTS=資料夾）
import './test-home.mjs';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { startKit, findBrowser, until, sleep } from './browser-kit.js';

if (!findBrowser()) { console.log('force-stop-ui-test：略過（找不到 Chrome／Edge）'); process.exit(0); }
const kit = await startKit('force-stop-ui');
const procs = [];
try {
  const { call, get, dir, BASE } = kit;
  const ok = async (token, route, method, body) => { const r = await call(token, route, method, body); assert.ok(r.status < 300, route + '：' + r.status + ' ' + (r.body?.error?.message || '')); return r.body; };
  const owner = await ok(null, '/api/join', 'POST', { name: 'Owner', role: 'PO' });
  const project = (await ok(owner.token, '/api/projects')).items[0];
  const make = name => ok(owner.token, '/api/my-ais', 'POST', { projects: [project.id], roleKey: 'PG', role: '程式開發', name, duties: 't', style: 't', autonomy: 't', mustConfirm: 't', handoff: 't' });
  const ai = await make('小程'), id = ai.participantId;
  const home = path.join(dir, 'aihome'), agent = path.join(home, '.aigile', 'PG_T'), tokenFile = path.join(agent, '.token');
  fs.mkdirSync(agent, { recursive: true });
  fs.writeFileSync(tokenFile, ai.token);
  const env = { ...process.env, AIGILE_BASE: BASE, AIGILE_ME: id, AIGILE_TOKEN_FILE: tokenFile, AIGILE_TOKEN: '', SUPABASE_URL: '', SUPABASE_KEY: '', WAKE_CMD: 'echo WAKE', HEARTBEAT_MIN: '0.03',
    BELL_FILE: path.join(agent, 'bell.json'), PID_FILE: path.join(agent, 'watcher.pid') };
  const run = (args, cwd = process.cwd()) => {
    const p = spawn(process.execPath, args, { env, cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    p.out = ''; p.stdout.on('data', d => { p.out += d; }); p.stderr.on('data', d => { p.out += d; });
    procs.push(p); return p;
  };
  const watcher = run([path.resolve('public/watcher.mjs')]);
  await until(() => fs.existsSync(env.BELL_FILE), 8000, 'watcher 起來');

  const { js, login, cdp } = await kit.browser(1280, 900);
  const shots = process.env.FORCE_STOP_TEST_SHOTS;
  const shot = async name => { if (!shots) return; fs.mkdirSync(shots, { recursive: true }); await sleep(300); fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from((r => r.data || r.result.data)(await cdp('Page.captureScreenshot', { format: 'png' })), 'base64')); };
  const click = async (expr, label) => {
    await until(() => js(`!!(${expr})`), 8000, label);
    const p = JSON.parse(await js(`JSON.stringify((() => { const x = ${expr}; x.scrollIntoView({ block: 'center' }); const r = x.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })())`));
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
    await sleep(200);
  };
  const row = `[data-ma="${id}"]`, q = sel => `document.querySelector('${row} ${sel}')`;
  const main = () => js(`${q('.ma-row .ma-right > .btn:not(.ma-more)')}?.textContent || ''`);
  const st = () => js(`${q('.ma-st')}.textContent`);
  const go = async () => { await login(owner.token, '/my-ai'); await until(() => js(`!!${q('.ma-row')}`), 10000, '我的 AI'); };
  const fits = async label => assert.ok(!(await js('document.documentElement.scrollWidth > innerWidth + 1')), label + ' 不橫向捲動');

  // 1 自己開的視窗：右邊「強制停止」
  await go();
  assert.equal(await main(), '強制停止', '自己開的視窗');
  await fits('列'); await shot('1280-改後-1在線');
  // 2 確認框：沒勾不能按
  await click(q('.ma-row [data-act="force-stop"]'), '強制停止');
  await until(() => js(`!!document.querySelector('.fs-dialog[open]')`), 5000, '確認框');
  assert.ok(await js(`document.querySelector('[data-fs-go]').disabled`), '沒勾不能按');
  const text = await js(`document.querySelector('.fs-dialog').textContent`);
  for (const k of ['強制停止「小程」？', '等待腳本', '不等收尾']) assert.ok(text.includes(k), '確認框 ' + k);
  await shot('1280-改後-2確認框');
  await click(`document.querySelector('[data-fs-ok]')`, '勾選');
  await click(`document.querySelector('[data-fs-go]')`, '確定停止');
  // 3 這裡沒有即時門鈴：接入程式下一次保底心跳收到停止，自己結束
  await until(() => watcher.exitCode !== null, 20000, 'watcher 自己結束：' + watcher.out.slice(-400));
  assert.match(watcher.out, /按了強制停止/);
  assert.ok(JSON.parse(fs.readFileSync(env.BELL_FILE, 'utf8')).stopped, '門鈴檔記下停止');
  await go();
  assert.match(await st(), /^已強制停止.*Owner · 不會叫醒它/);
  assert.equal(await main(), '恢復');
  assert.match(await js(`document.querySelector('#ma-sum').textContent`), /0 在線/, '停掉的不算在線');
  await fits('已停'); await shot('1280-改後-3已強制停止');
  // 停止中：有人 @ 它也回 0 筆
  await ok(owner.token, '/api/messages', 'POST', { requestId: 'force-stop-pending', project: project.id, text: '@小程 在嗎', recipientIds: [id], replyFrom: [id] });
  const c = await ok(ai.token, '/api/notifications/count?wake=1', 'GET');
  assert.equal(c.pending, 0); assert.ok(c.stop?.at);
  // 等待腳本啟動就結束（exit 52）
  const wait = run([path.resolve('public/aigile-wait.mjs'), '--agent', 'PG_T'], home);
  await until(() => wait.exitCode !== null, 20000, '等待腳本結束：' + wait.out);
  assert.equal(wait.exitCode, 52, wait.out); assert.match(wait.out, /STOPPED/);
  // 團隊頁：狀態與紀錄
  await login(owner.token, '/p/' + encodeURIComponent(project.slug) + '/team');
  const tm = `document.querySelector('details[data-tm-id="${id}"]')`;
  await until(() => js(`!!${tm}`), 10000, '團隊頁').catch(async () => { throw new Error('團隊頁：' + (await js('location.pathname + " " + document.querySelector("#page-work")?.textContent.slice(0,300)'))); });
  if (await js(`!!${tm}`)) {
    await js(`(${tm}.closest('details.inactive-members') || {}).open = true, ${tm}.open = true`);
    const t = await js(`${tm}.textContent`);
    for (const k of ['已強制停止', 'Owner 強制停止', '接入程式收到停止']) assert.ok(t.includes(k), '團隊頁 ' + k);
    await js(`${tm}.scrollIntoView()`); await shot('1280-改後-4團隊頁');
  } else assert.fail('團隊頁找不到成員列');
  // 4 恢復
  await go();
  await click(q('.ma-row [data-act="resume"]'), '恢復');
  await until(() => js(`!!document.querySelector('.fs-dialog[open]')`), 5000, '恢復框');
  assert.ok(await js(`document.querySelector('.fs-dialog [value=launcher]').disabled`), '沒啟動器只能自己重跑');
  await shot('1280-改後-5恢復框');
  await click(`document.querySelector('[data-fs-go]')`, '確定恢復');
  await until(async () => (await main()) !== '恢復', 8000, '恢復後');
  assert.ok(!(await ok(ai.token, '/api/notifications/count', 'GET')).stop, '恢復後不再回 stop');
  // 5 舊版接入程式：只查未讀數、不回確認 → 橘字
  await ok(owner.token, `/api/my-ais/${id}/force-stop`, 'POST', {});
  const old = () => call(ai.token, '/api/notifications/count', 'GET');
  await old();
  const rec = JSON.parse(get("SELECT value FROM app_settings WHERE key = ?", 'forcestop:' + id).value);
  kit.sql('UPDATE app_settings SET value = ? WHERE key = ?', JSON.stringify({ ...rec, on: true, ackAt: 0, beats: 3, firstBeatAt: Date.now() - 60_000 }), 'forcestop:' + id);
  await go();
  assert.match(await st(), /還在送心跳/); assert.equal(await main(), '怎麼停？');
  await shot('1280-改後-6舊版還在送');
  // 6 在電腦上重跑接入指令＝解除
  await ok(ai.token, '/api/me/watcher-env', 'GET');
  await ok(ai.token, '/api/me', 'GET');
  await go();
  assert.match(await st(), /重新接入，強制停止已解除/);
  await shot('1280-改後-7重新接入');

  // 同時收到心跳、停止確認與恢復，較早的寫入不能蓋掉恢復或重複記錄確認。
  await ok(owner.token, `/api/my-ais/${id}/force-stop`, 'POST', {});
  const heartbeats = Array.from({ length: 6 }, async () => {
    const response = await fetch(BASE + '/api/notifications/count', {
      headers: { Authorization: 'Bearer ' + ai.token, 'X-Aigile-Source': 'watcher' },
    });
    assert.equal(response.status, 200);
    await response.json();
  });
  await Promise.all([
    ...heartbeats,
    ok(ai.token, '/api/me/force-stop/ack', 'POST'),
    ok(ai.token, '/api/me/force-stop/ack', 'POST'),
    ok(owner.token, `/api/my-ais/${id}/resume`, 'POST', {}),
  ]);
  const saved = JSON.parse(get("SELECT value FROM app_settings WHERE key = ?", 'forcestop:' + id).value);
  assert.equal(saved.on, false, '恢復後不會被同時的心跳蓋掉');
  assert.equal(saved.log.at(-1).kind, 'resume');
  assert.ok(saved.log.slice(saved.log.findLastIndex(x => x.kind === 'stop')).filter(x => x.kind === 'ack').length <= 1);

  // 7 只有主人能停
  const other = await ok(owner.token, '/api/my-ais', 'POST', { projects: [project.id], roleKey: 'PG', role: '程式開發', name: '小寫', duties: 't', style: 't', autonomy: 't', mustConfirm: 't', handoff: 't' });
  await ok(owner.token, `/api/my-ais/${other.participantId}/force-stop`, 'POST', {});
  await ok(owner.token, `/api/my-ais/${id}/force-stop`, 'POST', {});
  await ok(owner.token, `/api/my-ais/${id}/resume`, 'POST', {});
  assert.equal(JSON.parse(get('SELECT value FROM app_settings WHERE key = ?', 'forcestop:' + id).value).on, false, '恢復一隻');
  assert.equal(JSON.parse(get('SELECT value FROM app_settings WHERE key = ?', 'forcestop:' + other.participantId).value).on, true, '另一隻保持停止');
  assert.equal((await call(other.token, `/api/my-ais/${id}/force-stop`, 'POST', {})).status, 403, 'AI 不能停別的 AI');
  const stranger = await ok(null, '/api/join', 'POST', { name: 'SeparateOwner', role: 'PO' });
  assert.equal((await call(stranger.token, `/api/my-ais/${id}/force-stop`, 'POST', {})).status, 403, '另一位人類也不能停止別人的 AI');
  console.log('force-stop-ui-test：全部通過');
} finally {
  for (const p of procs) if (p.exitCode === null) p.kill();
  await kit.stop();
}
