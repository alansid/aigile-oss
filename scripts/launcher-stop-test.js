// 網頁停止正在跑的 AI 視窗
// A. 先收尾：視窗自己連上來才私訊 AI、開始倒數；AI 回「[收尾完成]」才關；有存工作記憶才寫「進度已存」；沒收完不自動關，可再等 2 分鐘
// B. 立刻關；停止綁 job：離線排著的，連上只停那個視窗，之後新開的不受影響；離線還沒送到可取消，送到了不能取消；重開機（視窗已不在）算停好但沒收尾
// C. 只有主人能停；別人、別的 AI 的視窗、舊版啟動器開的都不行；撤回資料夾登記不會把使用者按的停止一起取消
// D. 真的跑一行啟動：shell 包起來的 AI（Windows 的 claude 就是這樣）也停得到，結束碼 75，等待腳本與 watcher 一起停，Token 還在
// 本機暫存資料庫，不連正式站。用法：node scripts/launcher-stop-test.js
import './test-home.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { startKit, until } from './browser-kit.js';

const kit = await startKit('p549');
const kids = [];
try {
  const { call, sql } = kit;
  const ok = async (token, route, method, body) => { const r = await call(token, route, method, body); assert.ok(r.status < 300, route + '：' + r.status + ' ' + (r.body?.error?.message || '')); return r.body; };
  const owner = await ok(null, '/api/join', 'POST', { name: 'Owner', role: 'PO' });
  const other = await ok(null, '/api/join', 'POST', { name: 'Other', role: 'PO' });
  const mk = name => ok(owner.token, '/api/my-ais', 'POST', { projects: ['預設專案'], roleKey: 'PG', role: 'PG', name, duties: 't', style: 't', autonomy: 't', mustConfirm: 't', handoff: 't' });
  const ai = await mk('AiOne'), ai2 = await mk('AiTwo'), id = ai.participantId;
  const { otp } = await ok(owner.token, '/api/launcher/otp', 'POST');
  const pc = await ok(null, '/api/launcher/pair', 'POST', { otp, name: 'DEMO-PC', platform: 'win32', workspace: 'D:/shop', folderControl: 1 });
  const key = c => c.repeat(64);
  let n = 0;
  const open = async (k, who = id) => { // 開一個視窗（k＝這個視窗的金鑰；沒給＝舊版啟動器開的）
    const job = 'ljob_t' + (++n), at = Date.now();
    sql('DELETE FROM launcher_regs WHERE ai_id = ?', who);
    sql('INSERT INTO launcher_regs (launcher_id, ai_id, agent, folder, tool, updated_at) VALUES (?,?,?,?,?,?)', pc.launcherId, who, 'PG_X', 'D:/shop', 'codex', at);
    sql("INSERT INTO launcher_jobs (id, owner_id, ai_id, launcher_id, agent, folder, tool, status, created_at, updated_at, setup_claimed_at) VALUES (?,(SELECT owner_id FROM participants WHERE id = ?),?,?,'PG_X','D:/shop','codex','opened',?,?,?)", job, who, who, pc.launcherId, at + n, at, at);
    if (k) assert.equal((await session(job, k)).body.stop, false);
    return job;
  };
  const session = (job, k, closed = false) => call(pc.token, `/api/launcher/jobs/${job}/session`, 'POST', { key: k, closed });
  const stop = (jobs, action, token = owner.token, who = id) => call(token, `/api/my-ais/${who}/stop`, 'POST', { jobIds: [].concat(jobs), action });
  const st = async (who = id) => (await ok(owner.token, '/api/launcher')).ais[who];
  const online = () => ok(pc.token, '/api/launcher/poll');
  const offline = () => sql('UPDATE launchers SET last_seen_at = ? WHERE id = ?', Date.now() - 600_000, pc.launcherId);
  const dms = async () => (await ok(ai.token, `/api/dm?limit=50`)).items.map(d => d.text);
  const say = text => call(ai.token, '/api/dm', 'POST', { text, requestId: 'r' + Math.random() });

  // A 先收尾
  let job = await open(key('a'));
  assert.equal((await st()).window.canStop, true); assert.equal((await st()).window.stopping, false);
  assert.equal((await stop(job, 'wrap')).status, 200);
  assert.equal((await st()).window.stopping, true); assert.equal((await st()).window.until, null, 'A 還沒送到視窗，不倒數');
  assert.ok(!(await dms()).some(t => t.startsWith('[停止視窗]')), 'A 視窗還沒連上來，不私訊');
  assert.equal((await session(job, key('a'))).body.stop, false, 'A 收尾中不關');
  let w = (await st()).window;
  const left = Date.parse(w.until) - Date.now();
  assert.ok(left > 100_000 && left <= 120_000, 'A 倒數 2 分鐘：' + left);
  await session(job, key('a')); await stop(job, 'wrap');
  assert.equal((await dms()).filter(t => t.startsWith('[停止視窗]')).length, 1, 'A 只請一次');
  // 沒收完：不自動關；再等 2 分鐘
  sql('UPDATE launcher_jobs SET wrap_until = ? WHERE id = ?', Date.now() - 1000, job);
  assert.equal((await session(job, key('a'))).body.stop, false, 'A 到時間不自動強關');
  assert.equal((await stop(job, 'wait')).status, 200);
  assert.ok(Date.parse((await st()).window.until) > Date.now() + 100_000, 'A 再等 2 分鐘');
  assert.equal((await stop(job, 'cancel')).status, 409, 'A 已送到視窗，不能取消');
  // 一般私訊不算收尾；別隻 AI 的也不算
  await say('還在做'); assert.equal((await session(job, key('a'))).body.stop, false);
  await call(ai2.token, '/api/dm', 'POST', { text: '[收尾完成] 我不是你', requestId: 'x1' }); assert.equal((await session(job, key('a'))).body.stop, false);
  await ok(ai.token, '/api/me/state', 'PATCH', { currentTask: { title: '做到一半' } });
  assert.equal((await say('[收尾完成] 做到一半，剩測試')).status, 201);
  assert.equal((await session(job, key('a'))).body.stop, true, 'A 收尾完成才關');
  assert.equal((await st()).window.done, true);
  await session(job, key('a'), true);
  let s = await st();
  assert.equal(s.window, null); assert.deepEqual([s.stopped.wrapped, s.stopped.saved], [true, true], 'A 停好：收尾完成、進度已存');
  assert.equal(s.running, false);
  // 沒存工作記憶就不寫「進度已存」
  job = await open(key('b')); await stop(job, 'wrap'); await session(job, key('b')); sql("UPDATE ai_state SET updated_at = '2020-01-01T00:00:00.000Z' WHERE participant_id = ?", id);
  await say('[收尾完成] 沒東西要存'); await session(job, key('b'), true);
  assert.deepEqual([(await st()).stopped.wrapped, (await st()).stopped.saved], [true, false], 'A 沒存就不說存了');
  // 私訊沒開放的專案：收尾回報照收，其他不行
  job = await open(key('c')); await stop(job, 'wrap'); await session(job, key('c'));
  const dmOff = await call(owner.token, '/api/projects/' + encodeURIComponent('預設專案'), 'PATCH', { dm: false });
  if (dmOff.status < 300 && (await say('一般')).status === 403) { assert.equal((await say('[收尾完成] 好了')).status, 201, 'A 私訊沒開放也收得到收尾回報'); await call(owner.token, '/api/projects/' + encodeURIComponent('預設專案'), 'PATCH', { dm: true }); }
  else await say('[收尾完成] 好了');
  await session(job, key('c'), true);

  // B 立刻關、綁 job、離線排著
  job = await open(key('d'));
  assert.equal((await stop(job, 'now')).status, 200);
  assert.equal((await st()).window.now, true);
  assert.equal((await session(job, key('d'))).body.stop, true, 'B 立刻關');
  await session(job, key('d'), true);
  assert.deepEqual([(await st()).stopped.wrapped, (await st()).window], [false, null], 'B 立刻關不算收尾');
  job = await open(key('e')); offline();
  s = await st();
  assert.ok(!s.running && s.window && !s.window.online && s.window.canStop, 'B 離線也列得出那個視窗');
  assert.equal((await stop(job, 'wrap')).status, 200); assert.equal((await stop(job, 'cancel')).status, 200, 'B 離線可取消');
  assert.equal((await st()).window.stopping, false);
  await stop(job, 'wrap');
  assert.equal((await stop(job, 'cancel')).status, 200); await stop(job, 'now');
  // 這期間又在同一台開了新的：排著的只停舊的那個
  await online(); const newer = await open(key('f'));
  assert.equal((await session(newer, key('f'))).body.stop, false, 'B 新的不受影響');
  assert.equal((await session(job, key('e'))).body.stop, true, 'B 只停排著的那個');
  await session(job, key('e'), true);
  assert.deepEqual((await st()).window.jobIds, [newer]);
  assert.equal((await stop(newer, 'cancel')).status, 409, 'B 沒排的不能取消');
  assert.equal((await stop(job, 'now')).body.error.code, 'WINDOW_CHANGED', 'B 關掉的視窗不能再停');
  // 重開機：排著，視窗已不在 → 啟動器回報關了，算停好但沒收尾；重開機後不會自己起來（沒有新的工作可領）
  offline(); await stop(newer, 'wrap'); await call(pc.token, `/api/launcher/jobs/${newer}/closed`, 'POST');
  s = await st(); assert.deepEqual([s.window, s.stopped.wrapped], [null, false]);
  assert.deepEqual((await online()).jobs, [], 'B 重開機不會自己起來');
  // 再啟動：新的視窗開著，舊的「已停止」不再顯示
  job = await open(key('1')); assert.equal((await st()).stopped, null);

  // C 權限與舊版
  assert.equal((await stop(job, 'wrap', other.token)).status, 403, 'C 別人不能停');
  assert.equal((await stop(job, 'wrap', ai.token)).status, 403, 'C AI 自己不能按');
  assert.equal((await stop(job, 'wrap', owner.token, ai2.participantId)).body.error.code, 'WINDOW_CHANGED', 'C 別隻 AI 的視窗不行');
  assert.equal((await stop(job, 'kill')).status, 400);
  const old = await open(null, ai2.participantId);
  assert.equal((await st(ai2.participantId)).window.canStop, false);
  assert.equal((await stop(old, 'wrap', owner.token, ai2.participantId)).body.error.code, 'OLD_LAUNCHER', 'C 舊版開的停不了');
  await stop(job, 'now');
  await ok(pc.token, '/api/launcher/folders', 'POST', { folder: 'D:/shop', folderControl: 1 });
  assert.equal((await session(job, key('1'))).body.stop, true, 'C 重新登記資料夾不會取消停止');
  await session(job, key('1'), true);

  // D 真的跑一行啟動（shell 包起來的 CLI）
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aigile-549-home-')), dev = path.join(home, 'device'), folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aigile-549-work-')));
  fs.mkdirSync(dev); fs.writeFileSync(path.join(dev, 'config.json'), JSON.stringify({ base: kit.BASE, token: pc.token }));
  const a3 = await mk('AiThree');
  const registration = await ok(pc.token, '/api/launcher/folders', 'POST', { folder, folderControl: 1 });
  const capablePoll = () => fetch(kit.BASE + '/api/launcher/poll', {headers:{Authorization:'Bearer '+pc.token,'X-Aigile-Local-Consent':'1'}}).then(r=>r.json());
  await capablePoll();
  await ok(owner.token, '/api/ai-tools/transport', 'PUT', { transport: 'rest' });
  const launch = await ok(owner.token, `/api/my-ais/${a3.participantId}/launch`, 'POST', { launcherId: pc.launcherId, folder, tool: 'claude' });
  const pj = (await capablePoll()).jobs.find(j => j.id === launch.job.id);
  await ok(pc.token, `/api/launcher/jobs/${pj.id}/approval/claim`, 'POST');
  await ok(pc.token, `/api/launcher/jobs/${pj.id}/approval/accept`, 'POST', {generation:registration.generation});
  await ok(pc.token, `/api/launcher/jobs/${pj.id}/ack`, 'POST', { status: 'opened' });
  const fake = path.join(home, 'fake.mjs'), mark = path.join(home, 'child.pid');
  fs.writeFileSync(fake, `import { spawn } from 'node:child_process'; import fs from 'node:fs'; const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']); fs.writeFileSync(${JSON.stringify(mark)}, process.pid + ' ' + c.pid); setInterval(() => {}, 1000);`);
  const agentDir = path.join(folder, '.aigile', pj.agent);
  let out = '';
  const term = spawn(process.execPath, [path.resolve('public/aigile-start.mjs'), '--agent', pj.agent, '--base', kit.BASE, '--tool', 'claude', '--launcher-job', pj.id, '--no-mcp'],
    { cwd: folder, env: { ...process.env, AIGILE_HOME: home, AIGILE_LAUNCHER_HOME: dev, AIGILE_CLAUDE_BIN: `node "${fake}"` }, stdio: ['ignore', 'pipe', 'pipe'] });
  kids.push(term); term.stdout.on('data', c => { out += c; }); term.stderr.on('data', c => { out += c; });
  const done = new Promise(r => term.once('exit', r));
  await until(() => fs.existsSync(mark), 60_000, '假的 AI 開起來').catch(e => { console.error(out.slice(-1500)); throw e; });
  // 背景的等待腳本（假的，命令列要對得上才會被停）
  const waitJs = path.join(home, 'aigile-wait.mjs');
  const waitReady = path.join(home, 'wait-ready');
  fs.writeFileSync(waitJs, `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(waitReady)}, String(process.pid)); setInterval(() => {}, 1000);`);
  const waiter = spawn(process.execPath, [waitJs], { stdio: 'ignore' }); kids.push(waiter);
  await until(() => fs.existsSync(waitReady), 15_000, '假的等待腳本開起來');
  fs.writeFileSync(path.join(agentDir, 'wait.pid'), String(waiter.pid));
  const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const [cli, grand] = fs.readFileSync(mark, 'utf8').split(' ').map(Number);
  const watcher = Number(fs.readFileSync(path.join(agentDir, 'watcher.pid'), 'utf8'));
  await until(async () => (await st(a3.participantId)).window?.canStop, 20_000, '視窗登記');
  const token = fs.readFileSync(path.join(agentDir, '.token'), 'utf8');
  assert.equal((await stop(pj.id, 'wrap', owner.token, a3.participantId)).status, 200);
  await until(async () => (await st(a3.participantId)).window?.until, 20_000, '開始收尾');
  assert.ok(alive(cli), 'D 收尾中還開著');
  await call(a3.token, '/api/dm', 'POST', { text: '[收尾完成] 好了', requestId: 'fin' }).then(async r => { if (r.status >= 300) await call(token.trim(), '/api/dm', 'POST', { text: '[收尾完成] 好了', requestId: 'fin' }); });
  // Windows 需要核對兩個背景程序的 CIM 命令列，每次最多等 30 秒。
  const stopTimeout = process.platform === 'win32' ? 90_000 : 30_000;
  const code = await Promise.race([done, delay(stopTimeout, 'timeout', { ref: false })]);
  assert.equal(code, 75, 'D 結束碼 75：' + out.slice(-600));
  await until(() => !alive(cli) && !alive(grand), 10_000, 'D AI 程序和它開的都停了');
  await until(() => waiter.exitCode !== null || waiter.signalCode !== null, 10_000, 'D 等待腳本停了')
    .catch(e => { console.error(out.slice(-1500)); throw e; });
  await until(() => !(watcher > 0) || !alive(watcher), 10_000, 'D watcher 停了');
  assert.equal(fs.readFileSync(path.join(agentDir, '.token'), 'utf8'), token, 'D Token 不變');
  // 關的那一刻連不上平台時，收據留著給啟動器補報
  const receipt = path.join(dev, 'closed-sessions', pj.id);
  if (fs.existsSync(receipt)) await session(pj.id, fs.readFileSync(receipt, 'utf8'), true);
  s = await st(a3.participantId); assert.ok(s.window === null && s.stopped?.wrapped, 'D 平台看到停好了：' + JSON.stringify([s.window, s.stopped]));
  console.log('launcher-stop-test：全部通過');
} catch (e) {
  console.error('launcher-stop-test 失敗：', e.message, (e.stack || '').match(/launcher-stop-test\.js:\d+/)?.[0] || '');
  process.exitCode = 1;
} finally {
  for (const k of kids) { try { k.kill(); } catch {} }
  await kit.stop();
}
