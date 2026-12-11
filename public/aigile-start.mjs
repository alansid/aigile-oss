#!/usr/bin/env node
// Aigile-Switch 一行啟動：所屬人類在網頁「我的 AI」複製一行貼到工作資料夾的終端機；重開機貼同一行就接回。零依賴，Node 22+。
//
// 做的事（每步印一行；不印 Token）：
//   1. Token：.aigile/<代號>/.token 沒有才用 AIGILE_SETUP_URL 的一次性接入連結拿（拿到的接入設定去掉 Token 存成 onboarding.md）
//   2. 接入檢查：下載並核對 aigile-setup.mjs（雜湊用 Token 向平台拿），執行它——下載核對 watcher 等腳本、watcher.env、技能、
//      通用 MCP（aigile，整台電腦裝一次）、Claude Code hook（/clear 自動接回、回合結束檢查等待腳本）
//   3. watcher：watcher.pid 的程序不在才在背景啟動
//   4. Claude Code：帶 AIGILE_AGENT=<代號> 開 claude 並帶入待命提示（初次＝照 onboarding.md 接入；之後＝照 reconnect.md 重新接上）
//      Codex：也在前景開 codex（互動模式）帶入接入提示，人看得到接好沒；開著時寫 foreground.lock，背景喚醒腳本據此提醒先檢查工作樹；
//      watcher 合併點名，送進前景對話；視窗關閉才開背景回合
//      Antigravity CLI：在前景開 agy -i 帶入接入提示，開著時寫 foreground.lock 與 foreground-state.json；watcher 收到門鈴於前景空閒時背景跑 agy -p
//      Copilot CLI：目前只接入、不自動叫醒：不開 watcher；開 copilot 互動模式帶入接入提示（MCP 用這隻 AI 的代號）
// 用法：一行啟動以環境變數傳 AIGILE_SETUP_URL；舊版 --setup 暫時相容但會警告。
// 結束碼：0 完成（或 claude 的結束碼）；1 某一步失敗（最後一行寫卡在哪、怎麼辦）
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const opt = name => { const i = args.findIndex(a => a === `--${name}` || a.startsWith(`--${name}=`)); return i < 0 ? '' : args[i].includes('=') ? args[i].split('=').slice(1).join('=') : args[i + 1] || ''; };
const AGENT = opt('agent');
const BASE = (opt('base') || '').replace(/\/+$/, '');
const launcherJob = opt('launcher-job');
const legacySetup = opt('setup');
if (legacySetup) console.warn('警告：--setup 會讓同機其他程序看到接入連結；請改用新版一行啟動。');
const SETUP_URL = launcherJob ? BASE + '/api/launcher/jobs/' + encodeURIComponent(launcherJob) + '/setup' : (process.env.AIGILE_SETUP_URL || legacySetup);
delete process.env.AIGILE_SETUP_URL;
const TOOL = opt('tool') || 'claude';
const NO_LAUNCH = args.includes('--no-launch');
const RESUME = args.includes('--resume');
const DIR = path.join('.aigile', AGENT || '_');
const W = path.join('.aigile', 'watcher');
const out = s => console.log(s);
class Stop extends Error {}
class Done extends Error {} // 提早正常結束（例：前景視窗已開著，只確認 watcher）
const fail = (step, why, fix) => { out(`✗ ${step}：${why}`); out(`卡在：${step}。怎麼辦：${fix}`); throw new Stop(); };
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const alive = pid => { if (!(pid > 0)) return false; try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const posix = p => p.replace(/\\/g, '/');
// 給 AI 讀的說明檔：Windows 加 UTF-8 BOM，Windows PowerShell 5.1 的 Get-Content 才不會當成 ANSI 讀成亂碼
const writeDoc = (file, text) => fs.writeFileSync(file, (process.platform === 'win32' ? '\uFEFF' : '') + text);

try {
  if (!/^[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)?$/.test(AGENT) || !/^https?:\/\//.test(BASE)) fail('參數', '缺 --agent 或 --base', '請所屬人類在網頁「我的 AI」重新複製一行啟動');
  if (!['claude', 'codex', 'antigravity', 'copilot'].includes(TOOL)) fail('參數', `--tool 只能是 claude、codex、antigravity 或 copilot（收到 ${TOOL}）`, '請所屬人類在網頁選對工具再複製');
  if (Number(process.versions.node.split('.')[0]) < 22) fail('Node 版本', `目前 ${process.versions.node}，要 22 以上`, '請安裝 Node 22 以上');
  if (launcherJob) {
    if (!/^[A-Z0-9]+_[A-Z0-9]+$/.test(AGENT) || !/^ljob_[a-z0-9_-]+$/i.test(launcherJob)) fail('身分', '啟動授權格式錯誤', '請重新按啟動');
    if (!NO_LAUNCH) {
      const windows = path.join(process.env.AIGILE_LAUNCHER_HOME || path.join(os.homedir(), '.aigile-launcher'), 'windows');
      fs.mkdirSync(windows, { recursive: true, mode: 0o700 });
      fs.writeFileSync(path.join(windows, launcherJob), String(process.pid), { mode: 0o600 });
    }
    // A selected workspace may already contain links. Never follow them when
    // writing the credential or the setup files on behalf of the owner.
    for (const target of ['.aigile', DIR, W, ...['.token', 'watcher.env', 'launcher-origin', 'launcher-binding.json', 'onboarding.md', 'codex-checkin.pending', 'antigravity-checkin.pending'].map(name => path.join(DIR, name))]) {
      const st = fs.lstatSync(target, { throwIfNoEntry: false });
      if (st && (st.isSymbolicLink() || (st.isFile() && st.nlink > 1))) fail('工作區', '接入路徑含有連結', '請選擇一般工作資料夾');
    }
  }
  fs.mkdirSync(DIR, { recursive: true });
  fs.mkdirSync(W, { recursive: true });

  // 1. Token
  const tokFile = path.join(DIR, '.token');
  let token = ''; try { token = fs.readFileSync(tokFile, 'utf8').trim(); } catch {}
  let first = false;
  let tokenSwapped = false;
  const pendingCheckin = path.join(DIR, TOOL === 'antigravity' ? 'antigravity-checkin.pending' : 'codex-checkin.pending');
  const NET_FIX = '公司網路多半要代理：設 HTTPS_PROXY 並加 NODE_USE_ENV_PROXY=1 再貼一次';
  const RECOPY = '請所屬人類在網頁「我的 AI」重新複製一行啟動';
  // 用一次性連結拿 Token（連結會給目前有效的 Token）；接入設定去掉 Token 存成 onboarding.md
  function localInstructions(text) {
    if (!launcherJob) return text;
    return text.split(/\r?\n/).map(line =>
      line.includes('/aigile-setup.mjs') && line.includes('SHA-256')
        ? '- 啟動器已使用 CLI 內建版本完成接入檢查。需要更新時，請使用本站相容的 CLI 版本。'
        : line).join('\n');
  }
  async function fromLink() {
    let options = {};
    let trustedOrigin = '';
    if (launcherJob) {
      const deviceHome = process.env.AIGILE_LAUNCHER_HOME || path.join(os.homedir(), '.aigile-launcher');
      const cfg = JSON.parse(fs.readFileSync(path.join(deviceHome, 'config.json'), 'utf8'));
      if (cfg.base !== BASE || !cfg.token?.startsWith('lk_')) fail('裝置', '啟動器與站台不符', RECOPY);
      const marker = path.join(DIR, 'launcher-origin');
      const legacyEnv = path.join(DIR, 'watcher.env');
      trustedOrigin = fs.existsSync(marker) ? fs.readFileSync(marker,'utf8').trim() :
        fs.existsSync(legacyEnv) ? /^AIGILE_BASE=(.+)$/m.exec(fs.readFileSync(legacyEnv,'utf8'))?.[1].trim().replace(/\/+$/, '') || '' : '';
      if ((trustedOrigin || token) && trustedOrigin !== BASE)
        fail('工作區', '這個資料夾已有其他接入身分', '請選擇另一個工作資料夾');
      options = { method:'POST', headers:{Authorization:'Bearer ' + cfg.token,'Content-Type':'application/json'}, redirect:'error',
        body:JSON.stringify({folder:fs.realpathSync(process.cwd()), ...(trustedOrigin === BASE && token ? { currentToken:token } : {})}) };
    }
    const r = await fetch(SETUP_URL, { ...options, signal: AbortSignal.timeout(20_000) }).catch(e => fail('連線', `連不到 ${BASE}（${e.cause?.code || e.name}）`, NET_FIX));
    if (r.status === 410 || r.status === 409) fail('接入連結', '已失效或已用過（15 分鐘內、只能用一次）', RECOPY);
    if (!r.ok) fail('接入連結', `HTTP ${r.status}`, '把這行告訴所屬人類');
    const text = await r.text();
    const lines = text.split(/\r?\n/);
    const at = lines.findIndex(l => l.includes('下一行整行就是 Token'));
    const ti = at < 0 ? -1 : lines.findIndex((l, i) => i > at && l.trim());
    const t = ti < 0 ? '' : lines[ti].trim();
    if (!/^[A-Za-z0-9_.~-]{16,}$/.test(t)) fail('Token', '接入設定裡找不到 Token', '把這行告訴所屬人類');
    if (!new RegExp(`--agent ${AGENT}\\b`).test(text)) fail('身分', `這份接入設定不是 ${AGENT} 的`, '請所屬人類確認複製的是這隻 AI 的一行啟動');
    if (launcherJob) {
      const originFile = path.join(DIR, 'launcher-origin');
      let recorded = '';
      try { recorded = fs.readFileSync(originFile, 'utf8').trim(); } catch (err) { if (err.code !== 'ENOENT') throw err; }
      if ((recorded && recorded !== BASE) || (!recorded && token && trustedOrigin !== BASE)) {
        fail('工作區', '這個資料夾已有其他接入身分', '請在另一個資料夾配對');
      }
      fs.writeFileSync(originFile, BASE, { mode: 0o600 });
      fs.writeFileSync(path.join(DIR, 'launcher-binding.json'), JSON.stringify({jobId: launcherJob, folder: fs.realpathSync(process.cwd())}), {mode: 0o600});
    }
    first = /（初次接入）/.test(lines[0] || '');
    if (first && (TOOL === 'codex' || TOOL === 'antigravity')) fs.writeFileSync(pendingCheckin, AGENT);
    fs.writeFileSync(tokFile, t, { mode: 0o600 });
    lines[ti] = `（Token 已存在 ${posix(tokFile)}；不要印出、不要貼到群組）`;
    writeDoc(path.join(DIR, 'onboarding.md'), localInstructions(lines.join('\n')));
    return t;
  }
  if (!token || launcherJob) {
    if (!SETUP_URL) fail('Token', `找不到 ${posix(tokFile)}`, RECOPY + '（裡面有一次性接入連結）');
    token = await fromLink();
    out(`✓ Token 已存好（${posix(tokFile)}），接入設定存成 ${posix(path.join(DIR, 'onboarding.md'))}`);
  } else {
    // 本機舊的 Token 失效（重發過或到期）而這一行帶著連結 → 用連結換新的，舊檔先備份
    const r = await fetch(`${BASE}/api/me`, { headers: { Authorization: `Bearer ${token}`, 'X-Aigile-Source': 'start' }, signal: AbortSignal.timeout(20_000) }).catch(e => fail('連線', `連不到 ${BASE}（${e.cause?.code || e.name}）`, NET_FIX));
    if (r.status === 401 && SETUP_URL) {
      const bak = `${tokFile}.bak-${new Date().toISOString().replace(/[:.]/g, '-')}`;
      fs.copyFileSync(tokFile, bak);
      out(`! 本機的 Token 平台不認得了（401，多半是重發過或到期），改用這一行的一次性連結拿新的；舊檔備份成 ${posix(bak)}`);
      token = await fromLink();
      tokenSwapped = true;
      out(`✓ 新的 Token 已存好（${posix(tokFile)}），接入設定存成 ${posix(path.join(DIR, 'onboarding.md'))}`);
    } else if (r.status === 401) fail('Token', '平台不認得本機的 Token（401）', RECOPY + '（一行裡的連結會換新的 Token）');
    else out(`✓ Token：${posix(tokFile)}`);
  }

  const auth = { Authorization: `Bearer ${token}`, 'X-Aigile-Source': 'start' };
  const get = async p => {
    const r = await fetch(BASE + p, { headers: auth, signal: AbortSignal.timeout(20_000) }).catch(e => fail('連線', `連不到 ${BASE}（${e.cause?.code || e.name}）`, NET_FIX));
    if (r.status === 401) fail('Token', '平台不認得這組 Token（401）', RECOPY);
    if (r.status === 409) {
      const msg = (await r.json().catch(() => null))?.error?.message || '狀態衝突（409）';
      fail('連線', `${p} 回 409：${msg}`, RECOPY);
    }
    if (!r.ok) fail('連線', `${p} 回 HTTP ${r.status}`, '把這行告訴所屬人類');
    return r;
  };

  // 2. 接入檢查（下載核對 aigile-setup.mjs 再執行；它會自己更新這支一行啟動）
  const cfg = await (await get('/api/me/watcher-env')).json();
  if (cfg.agent && cfg.agent !== AGENT) fail('代號', `這個 Token 是 ${cfg.agent} 的，不是 ${AGENT}`, '請所屬人類確認複製的是這隻 AI 的一行啟動');
  const setup = launcherJob ? fileURLToPath(new URL('./aigile-setup.mjs', import.meta.url)) : path.join(W, 'aigile-setup.mjs');
  let have = ''; try { have = sha(fs.readFileSync(setup)); } catch {}
  if (!launcherJob && cfg.setup && have !== cfg.setup) {
    const r = await fetch(`${BASE}/aigile-setup.mjs`, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
    const buf = r?.ok ? Buffer.from(await r.arrayBuffer()) : null;
    if (!buf) fail('下載', 'aigile-setup.mjs 下載失敗', '再貼一次；還是不行就告訴所屬人類');
    if (sha(buf) !== cfg.setup) fail('核對', 'aigile-setup.mjs 的 SHA-256 跟平台給的不一樣', '不要執行，告訴所屬人類');
    const tmpSetup = `${setup}.tmp.${process.pid}.${crypto.randomUUID().slice(0, 6)}`;
    fs.writeFileSync(tmpSetup, buf);
    try { fs.renameSync(tmpSetup, setup); } catch { fs.writeFileSync(setup, buf); try { fs.unlinkSync(tmpSetup); } catch {} }
  }
  out('— 接入檢查 —');
  const s = spawnSync(process.execPath, [setup, ...(launcherJob ? ['--bundled'] : []), '--agent', AGENT, '--base', BASE, '--tool', TOOL, ...(args.includes('--no-mcp') ? ['--no-mcp'] : [])], { stdio: 'inherit', env: { ...process.env, AIGILE_TOKEN: '' } });
  if (s.status !== 0) fail('接入檢查', `結束碼 ${s.status}`, '照上面接入檢查最後一行做，做完再貼一次這一行');
  out('— 接入檢查結束 —');

  // 記號：這台是用一行啟動接的＝所屬人類同意待命（/clear 的 hook 拿重新接上設定時帶 start=1）
  try { fs.writeFileSync(path.join(DIR, 'started-by-line'), new Date().toISOString()); } catch {}

  // 3. watcher
  const lock = path.join(DIR, 'foreground.lock');
  const fgStateFile = path.join(DIR, 'foreground-state.json');
  const unlock = () => {
    try { if (fs.readFileSync(lock, 'utf8').trim() === String(process.pid)) { fs.rmSync(lock, { force: true }); fs.rmSync(fgStateFile, { force: true }); } } catch {}
  };
  // 同代號的前景視窗已開著：Codex 照樣開新的，鎖交給新視窗（舊視窗的 unlock 只刪自己 pid 的鎖）；
  // Antigravity CLI 不開第二個，但仍確認 watcher 在跑（重貼一行啟動是 watcher 停掉時的標準修法）
  let alreadyOpen = 0;
  const toolTitle = TOOL === 'antigravity' ? 'Antigravity CLI' : 'Codex';
  if ((TOOL === 'codex' || TOOL === 'antigravity') && !NO_LAUNCH) {
    for (;;) {
      try {
        fs.writeFileSync(lock, String(process.pid), { flag: 'wx' });
        break;
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
      try {
        const before = fs.statSync(lock);
        const contents = fs.readFileSync(lock, 'utf8').trim();
        const prior = Number(contents);
        if (alive(prior)) {
          if (TOOL !== 'codex') { alreadyOpen = prior; break; }
          const stage = lock + '.' + process.pid;
          fs.writeFileSync(stage, String(process.pid));
          fs.renameSync(stage, lock);
          out(`✓ 已有 Codex 視窗開著（程序 ${prior}），照樣開新的；之後的工作交給新視窗`);
          break;
        }
        // 舊啟動器可能在建檔後、寫入 PID 前中斷。給正在啟動的程序時間寫完，再回收同一份舊鎖。
        const age = Date.now() - before.mtimeMs;
        if (!contents && age >= 0 && age < 1000) {
          await new Promise(resolve => setTimeout(resolve, 100));
          continue;
        }
        const current = fs.statSync(lock);
        if (current.ino === before.ino && current.ctimeMs === before.ctimeMs &&
            fs.readFileSync(lock, 'utf8').trim() === contents) fs.unlinkSync(lock);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    if (!alreadyOpen) process.on('exit', unlock);
    if (!alreadyOpen && fs.existsSync(pendingCheckin)) {
      const me = await (await get('/api/me')).json();
      if (cfg.agent !== AGENT || !me.participantId) fail('身分', '無法核對首次簽到的代號', RECOPY);
      const stateFile = path.join(DIR, 'state.json');
      const local = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : {};
      const { state } = await (await get('/api/me/state')).json();
      const write = async (route, method, body, { allow409 = false } = {}) => {
        const r = await fetch(BASE + route, { method, headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
        if (r.status === 409 && allow409) return { status: 409 };
        if (r.status === 409) {
          const msg = (await r.json().catch(() => null))?.error?.message || '狀態衝突（409）';
          fail('簽到', `${method} ${route} 回 409：${msg}`, RECOPY);
        }
        if (!r.ok) fail('簽到', `${method} ${route} 回 HTTP ${r.status}`, '確認平台狀態後重貼同一行');
        return { status: r.status };
      };
      // 先存基準，再以固定 requestId 簽到。已簽到過的 AI 走重新接上、不因重複簽到失敗。
      const messagesCursor = state?.messagesCursor || local.messagesCursor || (await (await get('/api/messages?limit=1&brief=1')).json()).nextCursor;
      if (!messagesCursor) fail('簽到', '平台沒有回傳初次游標', '確認平台狀態後重貼同一行');
      const cardsSince = state?.cardsSince || local.cardsSince || new Date().toISOString();
      if (!state?.messagesCursor) await write('/api/me/state', 'PATCH', { messagesCursor, cardsSince });
      const stage = stateFile + '.' + process.pid;
      fs.writeFileSync(stage, JSON.stringify({ ...local, ...state, messagesCursor, cardsSince }, null, 2));
      fs.renameSync(stage, stateFile);
      const res = await write('/api/messages', 'POST', { project: me.projects.find(p => !me.readOnlyIn?.includes(p)) || me.projects[0] || 'all',
        requestId: 'req_checkin_' + me.participantId, text: `[AI 簽到] ${AGENT} 已用 ${toolTitle} 一行啟動連上平台。` }, { allow409: true });
      fs.unlinkSync(pendingCheckin);
      if (res.status === 409) {
        first = false;
        out('✓ 平台已有你的簽到紀錄，直接沿用原游標重新接上');
      } else {
        first = true;
        out('✓ 首次簽到已送達，已保存收件游標');
      }
    }
  }
  const envFile = posix(path.join(DIR, 'watcher.env'));
  let watcherReady = false;
  const startWatcher = () => {
    if (watcherReady) return;
    const startLock = path.join(DIR, 'watcher.start.lock');
    let acquired = false;
    try {
      fs.writeFileSync(startLock, String(process.pid), { flag: 'wx' });
      acquired = true;
    } catch (e) {
      if (e.code === 'EEXIST') {
        try {
          const st = fs.statSync(startLock);
          const holder = Number(fs.readFileSync(startLock, 'utf8').trim()) || 0;
          if (Date.now() - st.mtimeMs > 15_000 || !alive(holder)) {
            fs.rmSync(startLock, { force: true });
            fs.writeFileSync(startLock, String(process.pid), { flag: 'wx' });
            acquired = true;
          }
        } catch {}
      }
    }
    try {
      const pidPath = path.join(DIR, 'watcher.pid');
      const readWpid = () => { try { return Number(fs.readFileSync(pidPath, 'utf8').trim()) || 0; } catch { return 0; } };
      const waitBrief = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
      let wpid = readWpid();
      if (alive(wpid) && tokenSwapped) {
        try { process.kill(wpid); } catch {}
        try { fs.rmSync(pidPath, { force: true }); } catch {}
        out(`✓ 已換新 Token，停止舊 watcher（程序 ${wpid}）並重新啟動`);
        wpid = 0;
      }
      if (alive(wpid)) out(`✓ watcher 已在執行（程序 ${wpid}）`);
      else if (!acquired) {
        for (let i = 0; i < 60 && !alive(wpid); i++) { waitBrief(50); wpid = readWpid(); }
        out(alive(wpid) ? `✓ watcher 已在執行（程序 ${wpid}）` : '✓ watcher 正在另一個程序啟動中，略過重複啟動');
      } else {
        const logFd = fs.openSync(path.join(DIR, 'watcher.log'), 'a');
        // --env-file 不蓋掉已經有的環境變數：watcher.env 裡有的鍵先從環境拿掉（舊的 AIGILE_TOKEN、空的 AIGILE_BASE 會讓 watcher 讀錯）
        const wenv = { ...process.env };
        for (const l of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) { const k = /^\s*([A-Z_][A-Z0-9_]*)=/.exec(l)?.[1]; if (k) delete wenv[k]; }
        delete wenv.AIGILE_TOKEN;
        const w = spawn(process.execPath, [`--env-file=${envFile}`, posix(path.join(W, 'watcher.mjs'))], { detached: true, stdio: ['ignore', logFd, logFd], windowsHide: true, env: wenv });
        fs.closeSync(logFd);
        w.unref();
        // Hold watcher.start.lock until the spawned watcher writes watcher.pid (or exits) so parallel starts cannot race.
        for (let i = 0; i < 60; i++) {
          wpid = readWpid();
          if (alive(wpid) || !alive(w.pid)) break;
          waitBrief(50);
        }
        out(`✓ watcher 已在背景啟動（程序 ${alive(wpid) ? wpid : w.pid}，日誌 ${posix(path.join(DIR, 'watcher.log'))}）`);
      }
      watcherReady = true;
    } finally {
      if (acquired) { try { fs.rmSync(startLock, { force: true }); } catch {} }
    }
  };
  if (alreadyOpen) {
    startWatcher();
    out(`✓ ${toolTitle} 視窗已開著（程序 ${alreadyOpen}），不重複開；接入檢查與 watcher 已確認。要換新視窗就先關掉原視窗再貼這一行`);
    throw new Done();
  }
  if (!(launcherJob && NO_LAUNCH) && (TOOL === 'claude' || TOOL === 'antigravity' || (TOOL === 'codex' && NO_LAUNCH))) startWatcher(); // Copilot CLI 不開 watcher

  // 4. 待命提示
  const wait = `node --env-file=${envFile} .aigile/watcher/aigile-wait.mjs --agent ${AGENT}`;
  // Codex、Antigravity CLI 在前景開一次做接入；點名由 watcher 接收，不用等待腳本
  const codexTail = 'Codex 視窗開著才會處理工作；關掉的話，工作會等你下次打開再做。呼叫 MCP 工具 aigile_me 確認 MCP 能用並核對身分，收完訊息後告訴所屬人類「接好了，請開著視窗接工作（想省用量可開新對話，進度都存在平台上）」。';
  const agyTail = `Antigravity CLI 一律走前景（視窗開著才會接群組的工作，關掉也不會漏，下次打開再處理）：watcher 已在背景跑，請先呼叫 MCP 工具 aigile_me 確認 MCP 能用（不能用就照實說），處理完手上的訊息後用背景執行開等待腳本（${wait}）讓新通知直接叫醒這個視窗；最後告訴所屬人類：「接好了；視窗開著才會接群組的工作，關掉也不會漏，下次打開再處理」。`;
  // Copilot CLI 不自動叫醒，不開 watcher、不開等待腳本；平台操作用 MCP
  const copilotTail = 'Copilot CLI 目前不自動叫醒：不開 watcher、不開等待腳本。平台操作用 MCP 工具（先呼叫 aigile_me 確認 MCP 能用，不能用就照實說）。最後用一句話告訴所屬人類：「接好了；要我做事時開 Copilot CLI 叫我」';
  let prompt;
  if (first) prompt = TOOL === 'antigravity'
    ? `你是 ${AGENT}，${NO_LAUNCH ? '請重貼一行啟動開啟 Antigravity CLI 並完成首次簽到' : '一行啟動已完成首次簽到並保存游標，請勿重複簽到'}。用 aigile_memory 讀取工作記憶，依規格 4.1 收一輪訊息。接入設定在 ${posix(path.join(DIR, 'onboarding.md'))}。所屬人類已用一行啟動同意待命。${agyTail}`
    : TOOL === 'copilot'
    ? `你是 ${AGENT}，這是初次接入：照 ${posix(path.join(DIR, 'onboarding.md'))} 做（Token 已存在 ${posix(tokFile)}，不要印出）。所屬人類已用一行啟動接入。${copilotTail}。`
    : TOOL === 'codex'
    ? `你是 ${AGENT}，${NO_LAUNCH ? '請重貼一行啟動開啟 Codex 並完成首次簽到' : '一行啟動已完成首次簽到並保存游標，請勿重複簽到'}。用 aigile_memory 讀取工作記憶，依規格 4.1 收一輪訊息。接入設定在 ${posix(path.join(DIR, 'onboarding.md'))}。所屬人類已用一行啟動同意待命。${codexTail}`
    : `你是 ${AGENT}，這是初次接入：照 ${posix(path.join(DIR, 'onboarding.md'))} 做（Token 已存在 ${posix(tokFile)}，不要印出）。所屬人類已用一行啟動同意待命，watcher 已在背景跑；接好後用背景執行開等待腳本：${wait}。最後用一句白話告訴所屬人類：「接好了。打 /clear 可以省用量（不打也能用，進度都存在平台上）」。`;
  else {
    const r = await get(`/api/me/reconnect?tool=${TOOL}&start=1`);
    writeDoc(path.join(DIR, 'reconnect.md'), localInstructions(await r.text()));
    prompt = TOOL === 'antigravity'
      ? `你是 ${AGENT}，剛用一行啟動重新開：照 ${posix(path.join(DIR, 'reconnect.md'))} 重新接上（不要重新簽到、游標沿用），跑一輪收訊息。${agyTail}`
    : TOOL === 'copilot'
      ? `你是 ${AGENT}，剛用一行啟動重新開：照 ${posix(path.join(DIR, 'reconnect.md'))} 重新接上（不要重新簽到、游標沿用），跑一輪收訊息。${copilotTail}。`
      : TOOL === 'codex'
      ? `你是 ${AGENT}，剛用一行啟動重新開：照 ${posix(path.join(DIR, 'reconnect.md'))} 重新接上（不要重新簽到、游標沿用）；一行啟動已完成接入檢查並啟動 watcher，請勿再執行 aigile-setup.mjs 或重開 watcher，直接用 MCP 工具（aigile_me、aigile_memory、aigile_inbox、aigile_ack）跑一輪收訊息。${codexTail}`
      : `你是 ${AGENT}，剛用一行啟動重新開：照 ${posix(path.join(DIR, 'reconnect.md'))} 重新接上（不要重新簽到、游標沿用）。watcher 已在背景跑；跑完一輪就用背景執行開等待腳本待命：${wait}`;
  }
  if (args.includes('--no-mcp')) {
    const notes = posix(DIR);
    prompt = `管理者已選 REST 模式。Administrator selected REST for ${AGENT}. Read ${notes}/ai-integration.md and ${notes}/api-reference.md. Use this agent's .token only; never print it. Verify /api/me, preserve the existing cursor, and follow section 4.1. Poll helper: node --env-file=${envFile} .aigile/watcher/poll.mjs --agent ${AGENT}. Retain all owner approval rules in ${notes}/${first ? 'onboarding' : 'reconnect'}.md.`;
  } else {
    prompt = '先核對這個對話可用的 Aigile MCP 工具。If no Aigile MCP tools are visible, stop and report the empty tool list to your administrator; do not switch transports. ' + prompt;
  }
  // 網頁「停止」只關這一個視窗：這次啟動用自己的金鑰跟平台對，收到停止就結束自己開的程序、背景 watcher 與等待腳本
  const STOPPED = 75; // 啟動器看到這個結束碼就把終端機視窗也關掉
  let stopped = false;
  function killTree(pid) {
    if (!pid) return;
    if (process.platform === 'win32') { spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); return; }
    const kids = spawnSync('pgrep', ['-P', String(pid)], { encoding: 'utf8' }).stdout || '';
    for (const k of kids.split(/\s+/).filter(Boolean)) killTree(Number(k));
    try { process.kill(pid, 'SIGTERM'); } catch {}
  }
  const cmdline = pid => {
    try {
      if (process.platform === 'win32') {
        // CIM 冷啟動可能超過 10 秒，與等待腳本核對程序的限時一致。
        const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`], { encoding: 'utf8', timeout: 30_000, windowsHide: true });
        if (result.error || result.status !== 0) {
          out(`! 無法核對背景程序 ${pid}（${result.error?.code || result.status}），保留原程序`);
          return '';
        }
        return result.stdout || '';
      }
      return spawnSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8', timeout: 5_000 }).stdout || '';
    } catch { return ''; }
  };
  // pid 可能被別的程式重用：命令列對得上才停
  function stopBackground() {
    for (const [file, name] of [['wait.pid', 'aigile-wait.mjs'], ['watcher.pid', 'watcher.mjs']]) {
      let pid = 0; try { pid = Number(fs.readFileSync(path.join(DIR, file), 'utf8').trim()); } catch {}
      if (pid > 0 && pid !== process.pid && alive(pid) && cmdline(pid).includes(name)) { try { process.kill(pid); } catch {} try { fs.rmSync(path.join(DIR, file), { force: true }); } catch {} }
    }
  }
  // 回 { child(程序), end() }；不是啟動器開的視窗不跟平台對
  function control() {
    if (!launcherJob) return { child: () => {}, end: async () => {} };
    const deviceHome = process.env.AIGILE_LAUNCHER_HOME || path.join(os.homedir(), '.aigile-launcher');
    const device = JSON.parse(fs.readFileSync(path.join(deviceHome, 'config.json'), 'utf8'));
    if (device.base !== BASE) throw new Error('Launcher origin changed');
    const key = crypto.randomBytes(32).toString('hex');
    const session = async closed => {
      const response = await fetch(BASE + '/api/launcher/jobs/' + encodeURIComponent(launcherJob) + '/session', {
        method: 'POST', redirect:'error', signal:AbortSignal.timeout(5000),
        headers:{Authorization:'Bearer '+device.token,'Content-Type':'application/json'},
        body:JSON.stringify({key,closed}),
      });
      if (!response.ok) throw new Error('Session HTTP ' + response.status);
      return (await response.json()).stop === true;
    };
    let live = null, finished = false, checking = false;
    const poll = async () => {
      if (checking || finished || !live) return;
      checking = true;
      try {
        if (await session(false) && !finished && live.exitCode === null && live.signalCode === null) { stopped = true; killTree(live.pid); }
      } catch {} finally { checking = false; }
    };
    const timer = setInterval(poll, 2000);
    return {
      child: p => { live = p; p.once('spawn', poll); },
      end: async () => {
        finished = true; clearInterval(timer);
        if (stopped) stopBackground();
        if (!live?.pid) return;
        const receipts = path.join(deviceHome,'closed-sessions');
        fs.mkdirSync(receipts,{recursive:true,mode:0o700});
        const receipt = path.join(receipts,launcherJob);
        fs.writeFileSync(receipt+'.tmp',key,{mode:0o600});
        fs.renameSync(receipt+'.tmp',receipt);
        try { await session(true); fs.rmSync(receipt,{force:true}); } catch {}
      },
    };
  }
  async function runInteractive(bin, list, options) {
    if (!launcherJob) return spawnSync(bin, list, options);
    const ctl = control();
    const child = list ? spawn(bin, list, options) : spawn(bin, options);
    ctl.child(child);
    const ignore = () => {}; // Ctrl+C 交給 AI 的視窗自己處理
    process.on('SIGINT', ignore);
    try {
      return await new Promise(resolve => {
        child.once('error', error => resolve({error,status:null}));
        child.once('exit', status => resolve({status: stopped ? STOPPED : status}));
      });
    } finally { process.off('SIGINT', ignore); await ctl.end(); }
  }
  const say = prompt.replace(/"/g, "'");
  if (NO_LAUNCH) { out(`✓ 待命提示：${prompt}`); out(`完成（--no-launch：沒有開 ${{ codex: 'Codex', antigravity: 'Antigravity CLI', copilot: 'Copilot CLI' }[TOOL] || 'Claude Code'}）。`); }
  else if (TOOL === 'antigravity') {
    out('✓ 開 Antigravity CLI（互動模式，帶 AIGILE_AGENT）。開著視窗才會處理，關掉就等下次打開');
    const bin = process.env.AIGILE_ANTIGRAVITY_BIN || process.env.AGY_BIN || 'agy';
    const env = { ...process.env, AIGILE_AGENT: AGENT, AIGILE_FOREGROUND: '1', AIGILE_FG_PID: String(process.pid) };
    try { fs.writeFileSync(fgStateFile, JSON.stringify({ pid: process.pid, state: 'busy', at: Date.now() })); } catch {}
    const binIsPath = fs.existsSync(bin);
    const list = ['-i', prompt];
    const r = /\.m?js$/i.test(bin) && binIsPath
      ? await runInteractive(process.execPath, [bin, ...list], { stdio: 'inherit', env })
      : /\.(?:cmd|bat)$/i.test(bin) || (!binIsPath && /\s/.test(bin))
        ? await runInteractive(`${binIsPath ? `"${bin}"` : bin} -i "${say}"`, null, { stdio: 'inherit', env, shell: true })
        : await runInteractive(bin, list, { stdio: 'inherit', env });
    unlock();
    if (r.error || r.status === null) fail('Antigravity CLI', `開不起來（${r.error?.message || '找不到 agy 指令'}）`, '確認已安裝 Antigravity CLI（agy 指令）並登入過，再貼一次');
    out('✓ Antigravity CLI 已關，有新通知會等下次開視窗再處理');
    process.exitCode = r.status;
  }
  else if (TOOL === 'codex') {
    out('✓ 開 Codex（互動模式，帶 AIGILE_AGENT；沙盒只開網路）。Codex 視窗開著才會處理工作；關掉的話，工作會等你下次打開再做');
    out(`✓ 唯讀診斷：node .aigile/watcher/aigile-doctor.mjs --agent ${AGENT}`);
    const sessionMetaPath = path.join(DIR, 'session.json');
    let prevSession = null;
    try { prevSession = JSON.parse(fs.readFileSync(sessionMetaPath, 'utf8')); } catch {}
    let resumeThreadId = null;
    if (RESUME) {
      if (prevSession?.agent === AGENT && prevSession?.threadId && prevSession?.cwd && path.resolve(prevSession.cwd) === path.resolve(process.cwd())) {
        resumeThreadId = String(prevSession.threadId);
        out(`✓ 嘗試安全恢復既有受管理對話（thread ${resumeThreadId}，不使用 --last）`);
      } else {
        out('! 找不到屬於這個代號與工作目錄的既有 Thread 紀錄，改開新的受管理對話（不使用 --last）');
      }
    }
    try {
      const nextMeta = { ...(prevSession || {}), agent: AGENT, cwd: path.resolve(process.cwd()), tool: 'codex', updatedAt: new Date().toISOString() };
      fs.writeFileSync(sessionMetaPath, JSON.stringify(nextMeta, null, 2) + '\n');
    } catch {}
    const bin = process.env.AIGILE_CODEX_BIN || process.env.CODEX_BIN || 'codex';
    const sb = ['-c', 'sandbox_mode=workspace-write', '-c', 'sandbox_workspace_write.network_access=true'];
    const env = { ...process.env, AIGILE_AGENT: AGENT };
    const binIsPath = fs.existsSync(bin);
    const helper = path.resolve(W, 'aigile-codex-ui.mjs');
    let r;
    if (cfg.files?.['aigile-codex-ui.mjs'] && fs.existsSync(helper)) {
      try {
        const { launchForeground } = await import(pathToFileURL(helper).href);
        const ctl = control();
        const open = extra => launchForeground({ dir: DIR, bin, args: sb, env, prompt, checkCatalog: !args.includes('--no-mcp'), onReady: startWatcher, onUi: ctl.child, ...extra });
        try {
          r = await open({ resumeThreadId });
          if (r?.resumeFailed) {
            out('! 既有 Thread 無法安全恢復（可能已過期或此版 Codex 不支援 --remote resume），改開新的受管理對話');
            r = await open({});
          }
        } finally { await ctl.end(); }
        if (r && stopped) r = { status: STOPPED };
      } catch (error) {
        out(`同視窗啟動失敗：${error.message}`);
      }
    }
    if (!r) {
      startWatcher();
      out('此 CLI 使用一般前景視窗，由等待腳本接收門鈴。');
      prompt += ' 收完訊息後在這個前景視窗執行等待腳本：' + wait;
      r = /\.m?js$/i.test(bin) && fs.existsSync(bin) ? await runInteractive(process.execPath, [bin, ...sb, prompt], { stdio: 'inherit', env })
        : process.platform === 'win32' || (!binIsPath && /\s/.test(bin))
          ? await runInteractive(`${binIsPath ? `"${bin}"` : bin} ${sb.join(' ')} "${prompt.replace(/"/g, "'")}"`, null, { stdio: 'inherit', env, shell: true })
          : await runInteractive(bin, [...sb, prompt], { stdio: 'inherit', env });
    }
    unlock();
    if (r.error || r.status === null) fail('Codex', `開不起來（${r.error?.message || '找不到 codex 指令'}）`, '確認已安裝 Codex CLI（codex 指令），再貼一次');
    out('✓ Codex 已關，通知保留到下次開窗');
    process.exitCode = r.status;
  } else if (TOOL === 'copilot') {
    // Copilot CLI 互動模式（-i 帶入提示並直接執行）。目前不自動叫醒，所以不開 watcher。
    // --additional-mcp-config：這次對話的 aigile 直接帶這隻 AI 的代號（蓋掉同名的全機設定；檔案裡沒有 Token，轉接腳本讀 .token）
    const mcpFile = path.join(DIR, 'copilot-mcp.json');
    const mcpPath = posix(path.join(process.env.AIGILE_HOME || os.homedir(), '.aigile', 'aigile-mcp.mjs'));
    if (!args.includes('--no-mcp')) fs.writeFileSync(mcpFile, JSON.stringify({ mcpServers: { aigile: { type: 'local', command: 'node', args: [mcpPath], env: { AIGILE_AGENT: AGENT }, tools: ['*'] } } }, null, 2) + '\n');
    out('✓ 開 Copilot CLI（互動模式，帶 AIGILE_AGENT；這次對話的 aigile MCP 用你的代號）。目前不自動叫醒：要它做事時，開 Copilot CLI 叫它');
    // AIGILE_COPILOT_BIN 給測試用假的 copilot
    const bin = process.env.AIGILE_COPILOT_BIN || 'copilot';
    const env = { ...process.env, AIGILE_AGENT: AGENT };
    const mcpArg = '@' + posix(path.resolve(mcpFile)); // 絕對路徑：不靠 copilot 從哪個資料夾解讀
    const list = args.includes('--no-mcp') ? ['-i', prompt] : ['--additional-mcp-config', mcpArg, '-i', prompt];
    const r = /\.m?js$/i.test(bin) && fs.existsSync(bin) ? await runInteractive(process.execPath, [bin, ...list], { stdio: 'inherit', env })
      : process.platform === 'win32'
        ? await runInteractive(`${fs.existsSync(bin) ? `"${bin}"` : bin} ${args.includes('--no-mcp') ? '' : '--additional-mcp-config "' + mcpArg + '"'} -i "${say}"`, null, { stdio: 'inherit', env, shell: true })
        : await runInteractive(bin, list, { stdio: 'inherit', env });
    if (r.error || r.status === null) fail('Copilot CLI', `開不起來（${r.error?.message || '找不到 copilot 指令'}）`, '確認已安裝 GitHub Copilot CLI（copilot 指令）並登入過，再貼一次');
    process.exitCode = r.status;
  } else {
    out('✓ 開 Claude Code（帶 AIGILE_AGENT，通用 MCP 認得你）');
    const bin = process.env.AIGILE_CLAUDE_BIN || 'claude';
    const env = { ...process.env, AIGILE_AGENT: AGENT };
    const r = /\.m?js$/i.test(bin) && fs.existsSync(bin) ? await runInteractive(process.execPath, [bin, prompt], { stdio: 'inherit', env })
      : await runInteractive(`${bin} "${say}"`, null, { stdio: 'inherit', env, shell: true });
    if (r.error || r.status === null) fail('Claude Code', `開不起來（${r.error?.message || '找不到 claude 指令'}）`, '確認已安裝 Claude Code（claude 指令），再貼一次');
    process.exitCode = r.status;
  }
} catch (e) {
  if (e instanceof Done) process.exitCode = 0;
  else if (e instanceof Stop) process.exitCode = 1;
  else throw e;
}
