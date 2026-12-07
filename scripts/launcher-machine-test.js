// 重新配對認得是同一台電腦
// A. 設定檔不見、同一台（同主人、不在線）：沿用原本那筆，名稱、資料夾、AI 登記都在；舊金鑰失效；紀錄裡開著的視窗當作已關，不擋重新啟動
// B. 在線的那筆不換金鑰，另開一筆；別人的、沒送識別的、識別不同的、移除過的都不沿用；名稱相同不算同一台
// C. 帶舊憑證照舊沿用；已配對的電腦輪詢時補上識別；格式不對的識別不收
// D. 只送雜湊：原值不出現在送出的內容；換站台雜湊不同；啟動器真的跑一次配對、刪設定檔再配對，還是同一筆
// E. 升級啟動器：版本不同的常駐程序由新的接手
// 本機暫存資料庫，不連正式站。用法：node scripts/launcher-machine-test.js
import './test-home.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { startKit, until } from './browser-kit.js';

const kit = await startKit('p544m');
const kids = [];
try {
  const { call, sql } = kit;
  const ok = async (token, route, method, body) => { const r = await call(token, route, method, body); assert.ok(r.status < 300, route + '：' + r.status + ' ' + (r.body?.error?.message || '')); return r.body; };
  const owner = await ok(null, '/api/join', 'POST', { name: 'Owner', role: 'PO' }), other = await ok(null, '/api/join', 'POST', { name: 'Other', role: 'PO' });
  const ai = await ok(owner.token, '/api/my-ais', 'POST', { projects: ['預設專案'], roleKey: 'PG', role: 'PG', name: 'AiOne', duties: 't', style: 't', autonomy: 't', mustConfirm: 't', handoff: 't' });
  const M = c => c.repeat(64);
  const pair = async (body, who = owner) => { const { otp } = await ok(who.token, '/api/launcher/otp', 'POST'); return ok(null, '/api/launcher/pair', 'POST', { otp, name: 'PC-A', platform: 'win32', workspace: 'D:/work', folderControl: 1, ...body }); };
  const list = async (who = owner) => (await ok(who.token, '/api/launcher')).launchers;
  const offline = id => sql('UPDATE launchers SET last_seen_at = ? WHERE id = ?', Date.now() - 600_000, id);

  // A
  const a = await pair({ machine: M('a') });
  await ok(owner.token, `/api/launchers/${a.launcherId}`, 'PATCH', { name: '我的筆電' });
  sql('INSERT INTO launcher_regs (launcher_id, ai_id, agent, folder, tool, updated_at) VALUES (?,?,?,?,?,?)', a.launcherId, ai.participantId, 'PG_X', 'D:/work', 'codex', Date.now());
  sql("INSERT INTO launcher_jobs (id, owner_id, ai_id, launcher_id, agent, folder, tool, status, created_at, updated_at, setup_claimed_at) VALUES ('ljob_m1',(SELECT owner_id FROM participants WHERE id = ?),?,?,'PG_X','D:/work','codex','opened',?,?,?)", ai.participantId, ai.participantId, a.launcherId, Date.now(), Date.now(), Date.now());
  offline(a.launcherId);
  const a2 = await pair({ machine: M('a'), workspace: 'D:/new' });
  assert.equal(a2.launcherId, a.launcherId, 'A 沿用同一筆');
  assert.equal(a2.name, '我的筆電', 'A 名稱不變');
  let l = await list();
  assert.equal(l.length, 1); assert.deepEqual(l[0].folders.slice().sort(), ['D:/new', 'D:/work'], 'A 資料夾還在');
  assert.equal(l[0].ais[0].aiId, ai.participantId, 'A AI 登記還在');
  assert.equal((await call(a.token, '/api/launcher/poll')).status, 401, 'A 舊金鑰失效'); assert.equal((await call(a2.token, '/api/launcher/poll')).status, 200);
  assert.equal((await ok(owner.token, '/api/launcher')).ais[ai.participantId].running, false, 'A 舊視窗不擋重新啟動');
  await fetch(kit.BASE + '/api/launcher/poll', {headers:{Authorization:'Bearer '+a2.token,'X-Aigile-Local-Consent':'1'}});
  assert.equal((await call(owner.token, `/api/my-ais/${ai.participantId}/launch`, 'POST', {})).status, 200);
  sql("UPDATE launcher_jobs SET status = 'timeout' WHERE status = 'pending'");

  // B 在線的不沿用
  const b = await pair({ machine: M('a') });
  assert.notEqual(b.launcherId, a.launcherId, 'B 在線的不換金鑰'); assert.equal((await call(a2.token, '/api/launcher/poll')).status, 200, 'B 在線那台照常');
  // 別人的、沒送的、不同的
  for (const x of (await list())) offline(x.id);
  const o = await pair({ machine: M('a') }, other);
  assert.ok(![a.launcherId, b.launcherId].includes(o.launcherId), 'B 別人的不沿用');
  const c = await pair({}); assert.ok(![a.launcherId, b.launcherId].includes(c.launcherId), 'B 沒送識別照舊新增（名稱相同不算）');
  const d = await pair({ machine: M('b') }); assert.ok(![a.launcherId, b.launcherId, c.launcherId].includes(d.launcherId), 'B 識別不同新增');
  // 移除過的不沿用
  offline(d.launcherId); await ok(owner.token, `/api/launchers/${d.launcherId}/disable`, 'POST');
  assert.notEqual((await pair({ machine: M('b') })).launcherId, d.launcherId, 'B 移除過的不沿用');

  // C
  const c2 = await pair({ deviceToken: c.token, machine: M('c') });
  assert.equal(c2.launcherId, c.launcherId); assert.equal(c2.token, c.token, 'C 帶舊憑證照舊');
  offline(c.launcherId); assert.equal((await pair({ machine: M('c') })).launcherId, c.launcherId, 'C 帶舊憑證那次補上的識別認得');
  const e = await pair({});
  await fetch(kit.BASE + '/api/launcher/poll', { headers: { Authorization: 'Bearer ' + e.token, 'X-Aigile-Machine': M('e') } });
  offline(e.launcherId); assert.equal((await pair({ machine: M('e') })).launcherId, e.launcherId, 'C 輪詢時補上的識別認得');
  const f = await pair({ machine: 'DESKTOP-GUID' }); offline(f.launcherId);
  assert.notEqual((await pair({ machine: 'DESKTOP-GUID' })).launcherId, f.launcherId, 'C 不是雜湊的不收');

  // D 真的跑啟動器
  const { machineHash } = await import('../packages/aigile-launcher/src/launcher-core.js');
  const h1 = machineHash('https://one.example', { AIGILE_LAUNCHER_MACHINE_ID: 'RAW-GUID-1' }), h2 = machineHash('https://two.example', { AIGILE_LAUNCHER_MACHINE_ID: 'RAW-GUID-1' });
  assert.match(h1, /^[0-9a-f]{64}$/); assert.notEqual(h1, h2, 'D 換站台不同'); assert.equal(machineHash('https://three.example', { AIGILE_LAUNCHER_MACHINE_ID: '' }), '', 'D 讀不到就不送');
  const pkg = path.resolve('packages/aigile-launcher'), home = fs.mkdtempSync(path.join(os.tmpdir(), 'aigile-544-home-')), work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aigile-544-work-')));
  const env = { ...process.env, AIGILE_LAUNCHER_HOME: path.join(home, 'l'), AIGILE_LAUNCHER_AUTOSTART_DIR: path.join(home, 'auto'), AIGILE_LAUNCHER_NO_LAUNCHCTL: '1', AIGILE_LAUNCHER_MACHINE_ID: 'RAW-GUID-9' };
  const cli = async (...args) => promisify(execFile)(process.execPath, [path.join(pkg, 'bin/aigile-launcher.mjs'), ...args], { cwd: work, env, timeout: 60_000 });
  const run = async () => { const before = new Set((await list()).map(x => x.id)); const { otp } = await ok(owner.token, '/api/launcher/otp', 'POST'); await cli(kit.BASE, '--otp', otp, '--no-daemon'); return { before, after: (await list()) }; };
  const r1 = await run(), mine = r1.after.find(x => !r1.before.has(x.id));
  assert.ok(mine && mine.folders.includes(work), 'D 第一次配對新增一筆');
  offline(mine.id); fs.rmSync(path.join(home, 'l'), { recursive: true, force: true }); // 設定檔不見
  const r2 = await run();
  assert.equal(r2.after.length, r2.before.size, 'D 重新配對不多一筆'); assert.ok(r2.after.find(x => x.id === mine.id).online, 'D 還是同一筆、變在線');
  const all = JSON.stringify(sql('SELECT 1') ?? '') + fs.readFileSync(path.join(home, 'l', 'config.json'), 'utf8');
  assert.ok(!all.includes('RAW-GUID-9'), 'D 原值不落地');

  // E 升級：版本不同的常駐程序由新的接手
  const inst = path.join(home, 'l', 'daemon-instance.json');
  const pidOf = () => { try { return JSON.parse(fs.readFileSync(inst, 'utf8')); } catch { return {}; } };
  const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
  await cli('start', kit.BASE);
  await until(() => pidOf().pid, 15_000, '常駐程序');
  const p1 = pidOf(); kids.push(p1.pid);
  await cli('start', kit.BASE); assert.equal(pidOf().pid, p1.pid, 'E 同版本不重開');
  fs.writeFileSync(inst, JSON.stringify({ ...p1, version: '1.3.0' }));
  await cli('start', kit.BASE);
  await until(() => pidOf().pid && pidOf().pid !== p1.pid, 15_000, '新的接手'); kids.push(pidOf().pid);
  await until(() => !alive(p1.pid), 15_000, 'E 舊的自己結束');
  assert.ok(alive(pidOf().pid));
  console.log('launcher-machine-test：全部通過');
} catch (e) {
  console.error('launcher-machine-test 失敗：', e.message, (e.stack || '').match(/launcher-machine-test\.js:\d+/)?.[0] || '');
  process.exitCode = 1;
} finally {
  for (const p of kids) { try { process.kill(p); } catch {} }
  await kit.stop();
}
