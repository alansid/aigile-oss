// 啟動器的腳本登記與執行（假伺服器，家目錄隔離，不碰真的啟動器）
// 1. 登記：要本人在終端機確認、AI 視窗不能登記；存絕對路徑與固定參數；同步只送編號、名稱、專案、逾時
// 2. 執行：只認登記的編號與准的專案；多帶欄位不跑；不經過 shell；成功／失敗／逾時／資料夾不見；一次一支；被領走不跑
// 3. 舊伺服器（poll 沒有 runs）不同步不跑；回報送不出去存本機補送；被關掉的回 interrupted
import './test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main, pollOnce, writeConfig, readLocalLogs } from '../packages/aigile-launcher/src/launcher-core.js';
import { readScripts, resolveProgram, stopScripts } from '../packages/aigile-launcher/src/scripts.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aigile-575-')));
const home = path.join(tmp, 'home'), work = path.join(tmp, 'work dir'), out = path.join(tmp, 'ran.txt');
fs.mkdirSync(work, { recursive: true });
const BASE = 'http://127.0.0.1:9', env = { ...process.env, AIGILE_LAUNCHER_HOME: home, AIGILE_AGENT: '' };
process.env.AIGILE_LAUNCHER_HOME = home;
process.env.AIGILE_LAUNCHER_MACHINE_ID = '';
process.env.AIGILE_SECRET_TEST = 'no';
writeConfig({ base: BASE, launcherId: 'ln_1', token: 'lk_test', name: '測試電腦' }, home);

// 假伺服器
const srv = { runs: [], caps: undefined, scripts: undefined, results: [], claims: [], claimStatus: 200, resultStatus: 200, support: true, syncStatus: 200 };
const reply = (status, body) => ({ ok: status < 300, status, json: async () => body });
const fetchFn = async (url, init = {}) => {
  const p = url.replace(BASE, ''), body = init.body ? JSON.parse(init.body) : null;
  assert.equal(init.headers.Authorization, 'Bearer lk_test');
  if (p === '/api/launcher/poll') { srv.caps = init.headers['X-Aigile-Launcher-Caps']; return reply(200, { jobs: [], removals: [], ...(srv.support && srv.caps === 'script' ? { runs: srv.runs } : {}) }); }
  if (p === '/api/launcher/scripts') { if (srv.syncStatus !== 200) return reply(srv.syncStatus, {}); srv.scripts = body.scripts; return reply(200, { accepted: body.scripts.map(s => s.id), skipped: [] }); }
  let m = /^\/api\/launcher\/runs\/([^/]+)\/(claim|result)$/.exec(p);
  assert.ok(m, p);
  if (m[2] === 'claim') { srv.claims.push(m[1]); return reply(srv.claimStatus, { key: 'key_' + m[1] }); }
  if (srv.resultStatus !== 200) return reply(srv.resultStatus, {});
  assert.equal(body.key, 'key_' + m[1]);
  srv.results.push({ id: m[1], ...body });
  srv.runs = srv.runs.filter(r => r.id !== m[1]);
  return reply(200, {});
};
const cwd0 = process.cwd();
const cli = async (args, { ask = async () => 'yes', dir = work, e = env } = {}) => {
  const lines = [], log = console.log;
  process.chdir(dir); console.log = (...a) => lines.push(a.join(' '));
  try { return { code: await main(['script', ...args], { env: e, fetchFn, askOwner: ask }), text: lines.join('\n') }; }
  finally { console.log = log; process.chdir(cwd0); }
};
const poll = () => pollOnce({ home, fetchFn });
const runOne = async (run, wait = true) => { srv.runs = [run]; const r = await poll(); const done = r.script?.running ? (wait ? await r.script.running : r.script.running) : r.script; return done; };

try {
  // 1. 登記
  await poll();
  assert.equal(srv.caps, undefined, '沒登記腳本就不多帶標頭');
  fs.writeFileSync(path.join(work, 'ok.mjs'), `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(out)}, JSON.stringify([process.argv.slice(2), process.cwd(), !!process.env.AIGILE_SECRET_TEST]) + '\\n');\nconsole.log('做完了');\n`);
  const node = path.basename(process.execPath).replace(/\.exe$/i, '');
  const envPath = { ...env, PATH: path.dirname(process.execPath) + path.delimiter + (env.PATH || env.Path || '') };
  await assert.rejects(cli(['add', '全套測試', '--project', '平台', node, 'ok.mjs'], { e: { ...envPath, AIGILE_AGENT: 'PG_X' } }), /AI 的視窗/, 'AI 視窗不能登記');
  await assert.rejects((async () => { process.chdir(work); try { return await main(['script', 'add', '全套測試', '--project', '平台', node, 'ok.mjs'], { env: envPath, fetchFn }); } finally { process.chdir(cwd0); } })(), /終端機自己執行/, '不是終端機（AI、排程）不能登記');
  for (const [args, want] of [
    [['add', 'a&b', '--project', '平台', node], /名稱/], [['add', '測試', node, 'x'], /--project/], [['add', '測試', '--project', '平台'], /跑哪支程式/],
    [['add', '測試', '--project', '平台', '--timeout', '1', node], /--timeout/], [['add', '測試', '--project', '平台', 'no-such-program-575'], /找不到程式/], [['add', '測試', '--shell', 'x', node], /不認得/],
  ]) await assert.rejects(cli(args, { e: envPath }), want, args.join(' '));
  assert.equal((await cli(['add', '全套測試', '--project', '平台', node, 'ok.mjs'], { ask: async () => 'n', e: envPath })).code, 1, '沒打 yes 不登記');
  assert.equal(readScripts(home).length, 0);
  assert.equal(srv.scripts, undefined, '沒登記就沒同步');
  const added = await cli(['add', '全套測試', '--project', '平台', '--timeout', '30', '--', node, 'ok.mjs', 'a b', '& echo hi', '--project', 'x'], { e: envPath });
  assert.match(added.text, /等於能決定跑什麼/, '老實提醒跑的是資料夾當下的程式');
  const s = readScripts(home)[0];
  assert.ok(path.isAbsolute(s.command) && s.folder === work && /^scr_[a-z0-9]{16}$/.test(s.id), JSON.stringify(s));
  assert.deepEqual(s.args, ['ok.mjs', 'a b', '& echo hi', '--project', 'x'], '程式名之後原樣當參數');
  assert.deepEqual(srv.scripts, [{ id: s.id, name: '全套測試', projects: ['平台'], timeoutSec: 30 }], '只送編號、名稱、專案、逾時');
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(home, 'scripts.json')).mode & 0o777, 0o600);
  if (process.platform === 'win32') {
    fs.writeFileSync(path.join(work, 'tool.cmd'), '@echo hi\r\n');
    assert.throws(() => resolveProgram('.\\tool.cmd', { cwd: work }), /shell/, '.cmd 不收');
    assert.throws(() => resolveProgram('tool', { cwd: work, env: { PATH: work } }), /shell/);
  }

  // 2. 執行
  let r = await runOne({ id: 'run_1', action: 'script', scriptId: s.id, project: '平台', timeoutSec: 30 });
  assert.equal(srv.caps, 'script');
  assert.deepEqual(r, { ok: true, exitCode: 0, reason: 'exit' });
  assert.deepEqual(srv.results.at(-1), { id: 'run_1', key: 'key_run_1', ok: true, exitCode: 0, reason: 'exit' });
  assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8').trim()), [['a b', '& echo hi', '--project', 'x'], work, false], '參數原樣、在登記的資料夾、不帶啟動器的環境變數');
  assert.match((await cli(['log', '全套測試'])).text, /成功[\s\S]*做完了/, '輸出留在本機');
  assert.ok(!JSON.stringify(srv.results).includes('做完了'), '輸出不外送');

  const ranBefore = fs.readFileSync(out, 'utf8');
  for (const bad of [{ scriptId: 'scr_' + 'x'.repeat(16) }, { project: '別的專案' }, { project: undefined }, { args: ['x'] }, { command: 'calc' }, { folder: work }]) {
    r = await runOne({ id: 'run_bad' + srv.results.length, action: 'script', scriptId: s.id, project: '平台', ...bad });
    assert.deepEqual(r, { ok: false, exitCode: null, reason: 'notRegistered' }, JSON.stringify(bad));
  }
  for (const bad of [{ action: 'exec' }, { id: 'run_../x' }, { id: 'ljob_1' }]) { const n = srv.claims.length; await runOne({ id: 'run_z', action: 'script', scriptId: s.id, project: '平台', ...bad }); assert.equal(srv.claims.length, n, '不合的連領都不領'); }
  srv.claimStatus = 409;
  assert.equal(await runOne({ id: 'run_taken', action: 'script', scriptId: s.id, project: '平台' }), null, '被領走不跑');
  srv.claimStatus = 200;
  assert.equal(fs.readFileSync(out, 'utf8'), ranBefore, '上面都沒有真的跑');

  fs.writeFileSync(path.join(work, 'bad.mjs'), 'process.exit(7);\n');
  fs.writeFileSync(path.join(work, 'slow.mjs'), `import { spawn } from 'node:child_process';\nconst c = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'inherit' });\nprocess.stdout.write('子程序 ' + c.pid + '\\n');\nsetInterval(() => {}, 1000);\n`);
  await cli(['add', '會失敗', '--project', '平台,另一個', node, 'bad.mjs'], { e: envPath });
  await cli(['add', '太久', '--project', '平台', '--timeout', '5', node, 'slow.mjs'], { e: envPath });
  const id = n => readScripts(home).find(x => x.name === n).id;
  assert.equal(srv.scripts.length, 3);
  assert.deepEqual(await runOne({ id: 'run_f', action: 'script', scriptId: id('會失敗'), project: '另一個' }), { ok: false, exitCode: 7, reason: 'exit' });

  // 逾時砍整棵；跑的時候輪詢照常、一次一支
  const slow = runOne({ id: 'run_slow', action: 'script', scriptId: id('太久'), project: '平台' });
  await new Promise(ok => setTimeout(ok, 1500));
  srv.runs.push({ id: 'run_wait', action: 'script', scriptId: s.id, project: '平台' });
  const claims = srv.claims.length;
  assert.equal((await poll()).script, null, '忙的時候不領');
  assert.equal(srv.claims.length, claims);
  assert.deepEqual(await slow, { ok: false, exitCode: null, reason: 'timeout' });
  const kid = Number(/子程序 (\d+)/.exec(fs.readFileSync(path.join(home, 'script-logs', 'run_slow.log'), 'utf8'))[1]);
  await new Promise(ok => setTimeout(ok, 500));
  assert.throws(() => process.kill(kid, 0), /ESRCH/, '它開的程序也砍掉');
  r = await poll();
  assert.equal((await r.script.running).ok, true, '空了接著跑下一支');

  // 3. 送不出去補送、重開中斷、舊伺服器
  srv.resultStatus = 500;
  const before = srv.results.length;
  await runOne({ id: 'run_retry', action: 'script', scriptId: s.id, project: '平台' });
  assert.equal(srv.results.length, before);
  srv.resultStatus = 200;
  const same = srv.claims.filter(x => x === 'run_retry').length;
  await poll();
  assert.deepEqual(srv.results.at(-1), { id: 'run_retry', key: 'key_run_retry', ok: true, exitCode: 0, reason: 'exit' }, '下一輪補送');
  assert.equal(srv.claims.filter(x => x === 'run_retry').length, same, '補送不重跑');
  assert.equal(fs.existsSync(path.join(home, 'script-runs', 'run_retry.json')), false);

  const cut = runOne({ id: 'run_cut', action: 'script', scriptId: id('太久'), project: '平台' }, false);
  await new Promise(ok => setTimeout(ok, 800));
  stopScripts(home);
  assert.equal((await cut).reason, 'interrupted', '啟動器關掉：停掉並回中斷');
  assert.equal(srv.results.at(-1).reason, 'interrupted');
  fs.writeFileSync(path.join(home, 'script-runs', 'run_dead.json'), JSON.stringify({ key: 'key_run_dead', scriptId: s.id, pid: 2 ** 30, startedAt: Date.now(), timeoutSec: 30 }));
  srv.runs = [];
  await poll();
  assert.deepEqual(srv.results.at(-1), { id: 'run_dead', key: 'key_run_dead', ok: false, exitCode: null, reason: 'interrupted' }, '上一個程序留下的回中斷、不重跑');

  fs.renameSync(work, work + '2');
  assert.equal((await runOne({ id: 'run_gone', action: 'script', scriptId: s.id, project: '平台' })).reason, 'folderMissing');
  fs.renameSync(work + '2', work);

  srv.support = false; srv.scripts = null;
  await cli(['remove', '會失敗']);
  assert.equal(readScripts(home).length, 2);
  fs.writeFileSync(path.join(home, 'scripts-synced.json'), '{}');
  srv.scripts = null; srv.runs = [{ id: 'run_old', action: 'script', scriptId: s.id, project: '平台' }];
  assert.equal((await poll()).script, null, '伺服器沒回 runs 就不跑');
  assert.equal(srv.scripts, null, '也不同步');
  srv.support = true; srv.runs = []; srv.syncStatus = 500;
  await poll(); await poll();
  srv.syncStatus = 200;
  await poll();
  assert.equal(srv.scripts, null, '同步失敗 10 分鐘內不一直重送');
  assert.ok(readLocalLogs(home, 50).some(l => l.detail === 'timeout'), '本機紀錄有');
  assert.match((await cli(['list'])).text, /全套測試[\s\S]*太久/);
  console.log('launcher-script-test：全部通過');
} finally { stopScripts(home); process.chdir(cwd0); fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); }
