// 流程的自動步驟在這台電腦跑腳本（零依賴）
// 安全底線：
//   - 指令、資料夾、逾時只存在這台電腦，由主人在終端機登記；伺服器只送登記編號，對不到就不跑。
//   - 不經過 shell、參數固定、限時；輸出只留最後一小段在本機，對外只回成功／失敗、結束碼、原因代號。
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { createHash, randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';

const DEFAULT_TIMEOUT = 600, MAX_TIMEOUT = 7200, MAX_SCRIPTS = 20, KEEP_OUTPUT = 65536, KEEP_LOGS = 20;
const NAME_RE = /^[^\s"'`<>|&;$\\/][^"'`<>|&;$\\/\r\n]{0,39}$/;
const RUN_ID = /^run_[A-Za-z0-9_-]{1,64}$/;
const JOB_KEYS = new Set(['id', 'action', 'scriptId', 'project', 'timeoutSec', 'createdAt']); // 多出來的欄位（例如指令、參數）一律不收
const running = new Map(); // runId → { home, entry, kill(), finish() }：這個程序正在跑的

const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } };
function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file);
}
const listFile = home => path.join(home, 'scripts.json');
const runFile = (home, id) => path.join(home, 'script-runs', id + '.json');
const syncFile = home => path.join(home, 'scripts-synced.json');

export const readScripts = home => { const v = readJson(listFile(home), []); return Array.isArray(v) ? v : []; };
// 送給伺服器的只有名稱、哪個專案、逾時；資料夾和指令不離開這台電腦
const publicList = home => readScripts(home).map(s => ({ id: s.id, name: s.name, projects: s.projects, timeoutSec: s.timeoutSec }));
const digest = v => createHash('sha256').update(JSON.stringify(v)).digest('hex');
// 換了配對（launcherId 變）也要重送
const needSync = (home, cfg) => { const last = readJson(syncFile(home), null); return last ? last.hash !== digest(publicList(home)) || (!!cfg && last.launcherId !== cfg.launcherId) : readScripts(home).length > 0; };
export const scriptHeaders = home => (readScripts(home).length || needSync(home) ? { 'X-Aigile-Launcher-Caps': 'script' } : {});

const auth = cfg => ({ Authorization: 'Bearer ' + cfg.token, 'Content-Type': 'application/json' });
const post = (cfg, route, body, fetchFn) => fetchFn(cfg.base.replace(/\/+$/, '') + route, {
  method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000), headers: auth(cfg), body: JSON.stringify(body),
});

export async function syncScripts(cfg, home, fetchFn) {
  const list = publicList(home), r = await post(cfg, '/api/launcher/scripts', { scripts: list }, fetchFn);
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error?.message || 'HTTP ' + r.status);
  writeJson(syncFile(home), { hash: digest(list), launcherId: cfg.launcherId });
  return (await r.json().catch(() => null))?.skipped || [];
}

// ---------- 登記 ----------
// 找到真正的執行檔並存絕對路徑，之後不再看 PATH。Windows 的 .cmd／.bat 一定要經過 shell，不收；npm、npx 換成 node 加它自己的 js
export function resolveProgram(name, { env = process.env, platform = process.platform, cwd = process.cwd() } = {}) {
  const win = platform === 'win32';
  if (win && /^np[mx]$/i.test(name)) {
    const js = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', name.toLowerCase() + '-cli.js');
    if (fs.existsSync(js)) return { command: process.execPath, args: [js] };
  }
  const bare = !/[\\/]/.test(name);
  const dirs = bare ? String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean) : [''];
  for (const dir of dirs) for (const ext of win && !path.extname(name) ? ['.exe', '.com', '.cmd', '.bat'] : ['']) {
    const file = path.resolve(cwd, dir, name + ext);
    let st; try { st = fs.statSync(file); } catch { continue; }
    if (!st.isFile()) continue;
    if (!win) { try { fs.accessSync(file, fs.constants.X_OK); } catch { continue; } }
    if (win && /\.(cmd|bat)$/i.test(file)) throw new Error(`${name} 是 .cmd／.bat，要經過 shell 才能跑，不能登記。請改登記 node 加上腳本檔，或 .exe`);
    return { command: file, args: [] };
  }
  throw new Error(`這台電腦找不到程式「${name}」`);
}

async function askOwner(question) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('登記腳本要由這台電腦的主人在終端機自己執行，AI 或排程不能代登記');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try { return await rl.question(question); } finally { rl.close(); }
}

const USAGE = `用法（在要跑的資料夾裡）：
  npx aigile-cli script add <名稱> --project <專案代號> [--project <另一個>] [--timeout 秒] [--site 站台網址] <程式> [參數…]
  npx aigile-cli script list | remove <名稱> | log <名稱>`;

const SKIP_WHY = { project: '你不在那個專案（或只能看），或沒有這個專案', name: '名稱不合', timeoutSec: '逾時不合', id: '編號不合', taken: '編號跟別台電腦重複' };
const ALNUM = 'abcdefghijklmnopqrstuvwxyz0123456789';
const newId = () => { let s = ''; while (s.length < 16) for (const b of randomBytes(16)) if (b < 252 && s.length < 16) s += ALNUM[b % 36]; return 'scr_' + s; };

export async function scriptMain(argv, { profiles, fetchFn = fetch, ask = askOwner, env = process.env, cwd = process.cwd(), out = console.log } = {}) {
  const [cmd, ...rest] = argv;
  const opts = { project: [], timeout: String(DEFAULT_TIMEOUT), site: '' }, pos = [];
  // 選項只認名稱前後這幾個；碰到程式名之後全部原樣當參數（PowerShell 會吃掉「--」，所以有沒有都可以）
  let i = 0;
  for (; i < rest.length; i++) {
    const a = rest[i];
    if (a === '--') { i++; break; }
    const m = /^--(project|timeout|site)(?:=(.*))?$/s.exec(a);
    if (m) {
      const v = m[2] ?? rest[++i];
      if (v === undefined || v === '') throw new Error('--' + m[1] + ' 後面要有內容');
      if (m[1] === 'project') opts.project.push(...v.split(',').map(s => s.trim()).filter(Boolean)); else opts[m[1]] = v;
    } else if (a.startsWith('--')) throw new Error('不認得的選項：' + a + '\n' + USAGE);
    else if (!pos.length) pos.push(a);
    else break;
  }
  const program = rest.slice(i), name = pos[0] || '';
  if (!['add', 'list', 'remove', 'log'].includes(cmd)) { out(USAGE); return cmd ? 1 : 0; }
  if (!profiles.length) throw new Error('這台電腦還沒配對。請到網頁「在電腦上跑」選「＋ 新電腦」，複製含 --otp 的整行指令來執行');
  if (cmd === 'list') {
    for (const p of profiles) {
      out(`${p.cfg.base}（${p.cfg.name}）`);
      const list = readScripts(p.home);
      for (const s of list) out(`  - ${s.name}：${[s.command, ...s.args].join(' ')}\n      資料夾 ${s.folder}，專案 ${s.projects.join('、')}，最多 ${s.timeoutSec} 秒${s.last ? `，上次 ${s.last.at} ${s.last.ok ? '成功' : '失敗'}（${s.last.reason}${s.last.exitCode == null ? '' : ' ' + s.last.exitCode}）` : ''}`);
      if (!list.length) out('  （沒有登記腳本）');
    }
    return 0;
  }
  const site = opts.site ? profiles.find(p => p.cfg.base === URL.parse(opts.site)?.origin) : profiles.length === 1 && profiles[0];
  if (!site) throw new Error(opts.site ? '找不到已配對的站台' : '這台電腦配對了好幾個站台，請加 --site 站台網址');
  const { home, cfg } = site, list = readScripts(home), old = list.find(s => s.name === name);
  const sync = async () => {
    try {
      const skipped = await syncScripts(cfg, home, fetchFn);
      out('✓ 已同步到 ' + cfg.base);
      for (const x of skipped) out(`! 「${readScripts(home).find(s => s.id === x.id)?.name || x.id}」網頁沒收：${SKIP_WHY[x.why] || x.why}`);
    }
    catch (e) { out('! 本機已存，還沒同步到網頁（' + e.message + '）；常駐程式連上後會再送'); }
  };
  if (cmd === 'log') {
    if (!old) throw new Error('沒有登記這個名稱：' + name);
    out(old.last ? `${old.last.at} ${old.last.ok ? '成功' : '失敗'}（${old.last.reason}）` : '還沒跑過');
    if (old.last) try { out(fs.readFileSync(path.join(home, 'script-logs', old.last.id + '.log'), 'utf8')); } catch { out('（沒有留下輸出）'); }
    return 0;
  }
  if (cmd === 'remove') {
    if (!old) throw new Error('沒有登記這個名稱：' + name);
    writeJson(listFile(home), list.filter(s => s !== old));
    out('✓ 已移除「' + name + '」');
    await sync();
    return 0;
  }
  if (env.AIGILE_AGENT) throw new Error('這是 AI 的視窗，不能登記腳本；請主人另開終端機執行');
  if (!NAME_RE.test(name) || name !== name.trim()) throw new Error('名稱 1 到 40 個字，不能有引號、斜線或 < > | & ; $');
  if (new Set(opts.project).size > 10) throw new Error('一支腳本最多准 10 個專案用');
  if (!opts.project.length) throw new Error('要用 --project 指定准哪個專案用（專案代號）');
  if (!program.length) throw new Error('要寫跑哪支程式\n' + USAGE);
  const timeoutSec = Number(opts.timeout);
  if (!Number.isSafeInteger(timeoutSec) || timeoutSec < 5 || timeoutSec > MAX_TIMEOUT) throw new Error(`--timeout 要是 5 到 ${MAX_TIMEOUT} 的整數（秒）`);
  if (!old && list.length >= MAX_SCRIPTS) throw new Error(`一台電腦最多登記 ${MAX_SCRIPTS} 支腳本`);
  const folder = fs.realpathSync(cwd), p = resolveProgram(program[0], { env, cwd: folder });
  const entry = { id: old?.id || newId(), name, folder, command: p.command, args: [...p.args, ...program.slice(1)], timeoutSec, projects: [...new Set(opts.project)] };
  out([old ? '要改掉已登記的「' + name + '」：' : '要登記：', `  名稱：${name}`, `  資料夾：${folder}`, `  程式：${entry.command}`, ...(entry.args.length ? [`  參數：${JSON.stringify(entry.args)}`] : []),
    `  最多跑：${timeoutSec} 秒`, `  准這些專案的流程用：${entry.projects.join('、')}`,
    '提醒：跑的是資料夾裡當下的程式。能改這個資料夾的人或 AI，等於能決定跑什麼。'].join('\n'));
  if (!/^(y|yes|是)$/i.test(String(await ask('確定登記請輸入 yes：')).trim())) { out('沒有登記。'); return 1; }
  writeJson(listFile(home), [...list.filter(s => s !== old), entry]);
  out('✓ 已登記「' + name + '」');
  await sync();
  return 0;
}

// ---------- 執行 ----------
function killTree(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore', timeout: 10_000 });
  else { try { process.kill(-child.pid, 'SIGKILL'); } catch {} }
  try { child.kill('SIGKILL'); } catch {}
}

function recordResult(home, id, entry, result, output = '') {
  writeJson(runFile(home, id), { ...readJson(runFile(home, id), null), result });
  const dir = path.join(home, 'script-logs');
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(dir, id + '.log'), output, { mode: 0o600 });
    const old = fs.readdirSync(dir).map(n => ({ n, t: fs.statSync(path.join(dir, n)).mtimeMs })).sort((a, b) => b.t - a.t).slice(KEEP_LOGS);
    for (const x of old) fs.rmSync(path.join(dir, x.n), { force: true });
    if (entry) writeJson(listFile(home), readScripts(home).map(s => (s.id === entry.id ? { ...s, last: { id, at: new Date().toISOString(), ...result } } : s)));
  } catch {} // 本機紀錄寫不了不影響回報
}

// 結果存本機，送到為止；伺服器說不用了（找不到、已結案）就丟掉
async function sendResult(cfg, home, id, fetchFn) {
  const rec = readJson(runFile(home, id), null), result = rec?.result;
  if (!result) return;
  const r = await post(cfg, `/api/launcher/runs/${id}/result`, { key: rec.key, ...result }, fetchFn).catch(() => null);
  if (r && (r.ok || [403, 404, 409, 410].includes(r.status))) fs.rmSync(runFile(home, id), { force: true });
}

function execute(home, id, entry) {
  return new Promise(resolve => {
    let tail = Buffer.alloc(0), done = false, timer = null, child = null;
    const finish = result => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      running.delete(id);
      recordResult(home, id, entry, result, tail.toString('utf8'));
      resolve(result);
    };
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^AIGILE_/i.test(k))); // 啟動器自己的設定不傳給腳本
    try {
      child = spawn(entry.command, entry.args, { cwd: entry.folder, env, shell: false, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch { return finish({ ok: false, exitCode: null, reason: 'spawnFailed' }); }
    running.set(id, { home, stop: () => { killTree(child); finish({ ok: false, exitCode: null, reason: 'interrupted' }); } });
    const keep = d => { tail = Buffer.concat([tail, d]); if (tail.length > KEEP_OUTPUT) tail = tail.subarray(tail.length - KEEP_OUTPUT); };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.once('error', () => finish({ ok: false, exitCode: null, reason: 'spawnFailed' }));
    const ended = code => finish({ ok: code === 0, exitCode: code, reason: 'exit' });
    child.once('close', ended);
    // 主程序結束但它開的程序還握著輸出，close 不會來：再等 2 秒就算結束
    child.once('exit', code => setTimeout(() => ended(code), 2000).unref());
    timer = setTimeout(() => { killTree(child); finish({ ok: false, exitCode: null, reason: 'timeout' }); }, entry.timeoutSec * 1000);
  });
}

const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; } };

// 上一個常駐程序領了沒跑完的（被關掉、重開機）：回報中斷，不自動重跑
function sweepInterrupted(home) {
  const dir = path.join(home, 'script-runs');
  if (!fs.existsSync(dir)) return [];
  const ids = fs.readdirSync(dir).filter(n => n.endsWith('.json')).map(n => n.slice(0, -5)).filter(id => RUN_ID.test(id));
  for (const id of ids) {
    const rec = readJson(runFile(home, id), null);
    if (!rec || rec.result || running.has(id)) continue;
    const late = Date.now() > rec.startedAt + (rec.timeoutSec + 60) * 1000;
    if (!late && rec.pid !== process.pid && alive(rec.pid)) continue;
    recordResult(home, id, readScripts(home).find(s => s.id === rec.scriptId), { ok: false, exitCode: null, reason: 'interrupted' });
  }
  return ids;
}

let busy = false; // 一台電腦一次跑一支；忙的時候不領，留在伺服器等
let retryAt = 0;
// 每輪輪詢後呼叫。回傳正在跑的那支（Promise），沒有就 null；不等它跑完，輪詢照常
export async function handleScripts(data, { home, cfg, fetchFn = fetch, log = () => {} }) {
  const left = sweepInterrupted(home);
  for (const id of left) await sendResult(cfg, home, id, fetchFn);
  if (!Array.isArray(data?.runs)) return null; // 伺服器還不支援：不同步、不跑
  if (needSync(home, cfg) && Date.now() >= retryAt) {
    try { await syncScripts(cfg, home, fetchFn); retryAt = 0; } catch { retryAt = Date.now() + 600_000; }
  }
  if (busy) return null;
  const job = data.runs.find(j => j && typeof j === 'object' && j.action === 'script' && RUN_ID.test(j.id) && !left.includes(j.id) && !fs.existsSync(runFile(home, j.id)));
  if (!job) return null;
  busy = true;
  try {
    const claim = await post(cfg, `/api/launcher/runs/${job.id}/claim`, {}, fetchFn).catch(() => null);
    if (!claim?.ok) { busy = false; return null; } // 別的程序領走、已取消、連不上：不跑
    const key = (await claim.json().catch(() => null))?.key;
    if (typeof key !== 'string' || !key) { busy = false; return null; }
    const entry = readScripts(home).find(s => s.id === job.scriptId);
    const refuse = Object.keys(job).some(k => !JOB_KEYS.has(k)) || !entry || !entry.projects.includes(job.project) ? 'notRegistered' : folderMissing(entry) ? 'folderMissing' : '';
    const end = async result => { busy = false; log({ jobId: job.id, agent: 'script', status: result.ok ? 'ok' : 'failed', detail: result.reason }); await sendResult(cfg, home, job.id, fetchFn); return result; };
    // 先記下領到的：之後怎麼斷都回報得出來
    writeJson(runFile(home, job.id), { key, scriptId: entry?.id, pid: process.pid, startedAt: Date.now(), timeoutSec: entry?.timeoutSec || 0 });
    if (refuse) {
      const result = { ok: false, exitCode: null, reason: refuse };
      recordResult(home, job.id, refuse === 'folderMissing' ? entry : null, result);
      return end(result);
    }
    log({ jobId: job.id, agent: 'script', status: 'started', detail: entry.name });
    return { running: execute(home, job.id, entry).then(end) };
  } catch (e) { busy = false; throw e; }
}

function folderMissing(entry) {
  try { return !fs.statSync(entry.folder).isDirectory() || fs.realpathSync(entry.folder) !== entry.folder; } catch { return true; }
}

// 常駐程序要結束：停掉這個家目錄正在跑的腳本，留下「中斷」等下次送
export function stopScripts(home) {
  for (const r of [...running.values()]) if (r.home === home) r.stop();
}
