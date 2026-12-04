#!/usr/bin/env node
// Aigile-Switch watcher：零 Token 待機，被指定時才喚醒 AI。零依賴，需要 Node 22+（內建 WebSocket、fetch 串流）。
// 即時：平台有內建即時通道（本機／Docker 版的 /api/live）就用它；沒有才用 Supabase Realtime；都沒有就只做保底巡檢。
//
// 運作：
//   1. 連 Supabase Realtime 的頻道待機，收到「門鈴」（只含 AI 的 ID、時間與簽章，不含內文）。
//   2. 門鈴要有平台用「自己的 Token」簽的章才算數（不符就略過、不打平台）；
//      命中自己之後，仍一律先用自己的 Token 查未讀通知數，有待處理才執行喚醒指令。
//   3. 每 15 分鐘做一次保底巡檢（同一個未讀數呼叫，也是待命心跳，標頭 X-Aigile-Source: watcher）。
//   4. 連線失敗會記錄原因並每 15 秒重試；期間仍會每 15 分鐘巡檢，不會靜默失效。
//
// 設定（環境變數，金鑰與 Token 不要進 git、不要貼群組）：
//   AIGILE_BASE        平台網址，例如 https://<你的 Worker 名稱>.<你的帳號>.workers.dev
//   AIGILE_TOKEN       這個 AI 自己的 Token（或用 AIGILE_TOKEN_FILE 指向存 Token 的檔案）
//   AIGILE_ME          這個 AI 的 participantId（GET /api/me 可查）
//   SUPABASE_URL       例如 https://xxxx.supabase.co
//   SUPABASE_KEY       Supabase 的 anon key
//   SUPABASE_TOPIC     頻道名稱，要與平台設定相同（預設 aigile-switch）
//   WAKE_CMD           喚醒指令（依你的 AI 而定，例如 claude -p "請收訊息並處理"、codex exec "…"）；只記錄模式可不設
//   WATCH_ONLY=1       只記錄模式：連線、查未讀數、送待命心跳、寫日誌，不執行喚醒指令；有 BELL_FILE 時仍寫門鈴（等待腳本會醒）
//   HEARTBEAT_MIN      巡檢／心跳間隔，預設 15 分鐘
//   BELL_FILE          門鈴檔，例如 .aigile/PG/bell.json：有新的待處理通知就寫入筆數與時間，
//                      每 5 分鐘寫一次本機心跳（不連平台）；aigile-wait.mjs 只盯這個檔，沒事時不連平台
//   PID_FILE           啟動時把自己的程序編號寫進這個檔（例如 .aigile/PG/watcher.pid），結束時刪掉
//   WAKE_MAX_PER_HOUR  每小時最多叫醒幾次；WAKE_MAX_PER_DAY 每 24 小時最多幾次（0＝不限）。預設依接法：
//                      WAKE_CMD 是 echo（Claude Code：只寫門鈴，等待腳本醒）每小時 12、每天 60；其他（opencode 等，每次都跑模型）每小時 3、每天 15
//                      到上限就先不叫醒，時段過了自動補叫，並私訊所屬人類一次；次數記在門鈴檔，重開 watcher 不歸零
//                      PO 預設較高：echo 每小時 30、每天 150；其他每小時 6、每天 30（啟動時查 GET /api/me 的角色）。
//                      上限通知由平台私訊所屬人類（一天一次），不貼專案群組
//   WAKE_MERGE_SEC     收到門鈴後等幾秒再查（預設 25，0＝不等）：期間新到的通知合併成一次叫醒
//   WAKE_TIMEOUT_MIN   單次喚醒最多跑幾分鐘，預設 10（0＝不限）；超過就把喚醒指令連同它開的程序停掉，並私訊所屬人類
// 代理：fetch 可設 NODE_USE_ENV_PROXY=1 搭配 HTTPS_PROXY；WebSocket 若被代理擋住會記錄原因並退回巡檢模式。
import { spawn, execFile } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import path from 'node:path';
const projectRules = import('./aigile-project-rules.mjs').then(m => m.syncProjectApprovalRules, () => null);
import { createHash, createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const env = process.env;
const BASE = (env.AIGILE_BASE || '').replace(/\/+$/, '');
// 有 AIGILE_TOKEN_FILE 就以檔案為準：舊的 AIGILE_TOKEN 環境變數不能蓋掉剛換好的 Token 檔
let TOKEN = '';
try { if (env.AIGILE_TOKEN_FILE) TOKEN = readFileSync(env.AIGILE_TOKEN_FILE, 'utf8').trim(); } catch {}
TOKEN = TOKEN || env.AIGILE_TOKEN || '';
const ME = env.AIGILE_ME || '';
const SB_URL = (env.SUPABASE_URL || '').replace(/\/+$/, '');
const SB_KEY = env.SUPABASE_KEY || '';
const TOPIC = env.SUPABASE_TOPIC || 'aigile-switch';
const WAKE_CMD = env.WAKE_CMD || '';
const WATCH_ONLY = env.WATCH_ONLY === '1';
const HEARTBEAT_MS = (Number(env.HEARTBEAT_MIN) || 15) * 60_000;
const BELL_FILE = env.BELL_FILE || '';
const PID_FILE = env.PID_FILE || '';
const num = (v, d) => (v === undefined || v === '' || !Number.isFinite(Number(v)) ? d : Math.max(0, Number(v)));
const BELL_ONLY = /^\s*echo\b/i.test(WAKE_CMD); // 只寫門鈴的接法，叫醒本身不耗模型用量
let MAX_HOUR = num(env.WAKE_MAX_PER_HOUR, BELL_ONLY ? 12 : 3), MAX_DAY = num(env.WAKE_MAX_PER_DAY, BELL_ONLY ? 60 : 15);
// 角色預設（環境變數有設就以環境變數為準）。PO 一輪常被多人找，原本每小時 12 次很快就被暫停
const ROLE_MAX = { PO: { bell: [30, 150], run: [6, 30] } };
const MERGE_MS = num(env.WAKE_MERGE_SEC, 25) * 1000;
const TIMEOUT_MS = num(env.WAKE_TIMEOUT_MIN, 10) * 60_000;
const HOUR_MS = 3_600_000, DAY_MS = 24 * HOUR_MS;
const SID = randomUUID(); // 會跑模型的接法向平台登記這個 watcher（後登記的算數）；只寫門鈴的由等待腳本登記

const log = (...a) => console.log(new Date().toISOString(), ...a);
if (!BASE || !TOKEN || !ME || (!WAKE_CMD && !WATCH_ONLY)) {
  console.error('缺少設定：AIGILE_BASE、AIGILE_TOKEN（或 AIGILE_TOKEN_FILE）、AIGILE_ME 都要設；WAKE_CMD 必須設，只記錄模式（WATCH_ONLY=1）除外。');
  process.exit(1);
}

let running = false, queued = false;
// 門鈴檔（寫到暫存檔再改名，讀的一方不會讀到寫一半的內容）
const bell = { v: 1, seq: 0, pending: 0, bellAt: null, heartbeatAt: null, pid: process.pid, wakes: [] };
// 叫醒時間記在門鈴檔，重開 watcher 也接著算（避免反覆重開繞過上限）
if (BELL_FILE) { try { const old = JSON.parse(readFileSync(BELL_FILE, 'utf8')); bell.seq = old.seq || 0; if (Array.isArray(old.wakes)) bell.wakes = old.wakes.filter(t => Date.now() - t < DAY_MS); } catch {} }
function writeBell(patch = {}) {
  if (!BELL_FILE) return;
  Object.assign(bell, patch, { heartbeatAt: new Date().toISOString(), pid: process.pid });
  const text = JSON.stringify(bell);
  try { writeFileSync(BELL_FILE + '.tmp', text); } catch (e) { return log('寫門鈴檔失敗：', e.message); }
  // Windows 上門鈴檔正被讀（等待腳本、防毒）時，rename 會回 EPERM／EBUSY：稍等重試，還是不行就直接覆寫，不放棄
  for (let i = 0; i < 5; i++) {
    try { renameSync(BELL_FILE + '.tmp', BELL_FILE); return; } catch (e) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) break;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30);
    }
  }
  try { writeFileSync(BELL_FILE, text); try { unlinkSync(BELL_FILE + '.tmp'); } catch {} }
  catch (e) { log('寫門鈴檔失敗：', e.message); }
}
function ring(pending) { writeBell({ seq: bell.seq + 1, pending, bellAt: new Date().toISOString() }); }
const woken = new Set(); // 已經為它喚醒過的通知 ID：只要有「沒喚醒過的新通知」就喚醒，不靠未讀數或時間間隔判斷
try { for (const id of JSON.parse(env.AIGILE_WOKEN || '[]')) woken.add(id); } catch {}
const uiKind = PID_FILE ? (/aigile-codex\.mjs\b/.test(WAKE_CMD) ? 'codex' : /aigile-antigravity\.mjs\b/.test(WAKE_CMD) ? 'antigravity' : null) : null;
const uiDir = uiKind ? path.dirname(PID_FILE) : null;
const FG_MODE = 'auto'; // 忽略舊的 --foreground／WAKE_FOREGROUND 設定
const WAIT_PID_FILE = BELL_FILE ? path.join(path.dirname(BELL_FILE), 'wait.pid') : '';
const SID_FILE = PID_FILE ? path.join(path.dirname(PID_FILE), 'watcher.sid') : '';
const HYBRID_SID = uiKind === 'codex';
let uiTimer;
let uiFailureSince;
function pidAlive(pid) {
  if (!(pid > 0)) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}
function waitAlive() {
  if (!WAIT_PID_FILE) return false;
  let pid = 0, fresh = false;
  try { pid = Number(readFileSync(WAIT_PID_FILE, 'utf8').trim()) || 0; fresh = Date.now() - statSync(WAIT_PID_FILE).mtimeMs < 5 * 60_000; } catch {}
  return fresh && pidAlive(pid);
}
async function foregroundStatus() {
  if (!uiDir) {
    uiFailureSince = undefined;
    return 'closed';
  }
  if (uiKind === 'antigravity') {
    uiFailureSince = undefined;
    let pid = 0;
    try { pid = Number(readFileSync(path.join(uiDir, 'foreground.lock'), 'utf8').trim()) || 0; } catch {}
    if (!pidAlive(pid)) return 'closed';
    try {
      const st = JSON.parse(readFileSync(path.join(uiDir, 'foreground-state.json'), 'utf8'));
      if (st.state === 'busy' && (!st.pid || st.pid === pid) && Number.isFinite(st.at) && Date.now() - st.at < 15 * 60_000) return 'busy';
    } catch {}
    return 'idle';
  }
  if (!existsSync(path.join(uiDir, 'foreground-ui.json'))) {
    uiFailureSince = undefined;
    return 'closed';
  }
  try {
    const { inspectForeground } = await import('./aigile-codex-ui.mjs');
    const status = await inspectForeground(uiDir);
    uiFailureSince = undefined;
    return status;
  } catch (error) {
    if (uiFailureSince === undefined) {
      uiFailureSince = Date.now();
      log('檢查前景對話失敗，稍後重試：', error.message);
    }
    return Date.now() - uiFailureSince >= 60_000 ? 'unavailable' : 'busy';
  }
}
function waitForIdle() {
  if (uiTimer) return;
  uiTimer = setTimeout(async function poll() {
    const st = await foregroundStatus();
    if (st === 'busy' || (uiKind === 'antigravity' && BELL_FILE && st !== 'closed' && !waitAlive())) {
      uiTimer = setTimeout(poll, 2000);
      return;
    }
    uiTimer = null;
    check('前景對話已可接收');
  }, 2000);
}

// Token 檔換過（人類在網頁重發）就換用新的：401 時重讀一次 AIGILE_TOKEN_FILE，不用重開 watcher
function reloadToken() {
  if (!env.AIGILE_TOKEN_FILE) return false;
  let t = ''; try { t = readFileSync(env.AIGILE_TOKEN_FILE, 'utf8').trim(); } catch { return false; }
  if (!t || t === TOKEN) return false;
  TOKEN = t; log('Token 檔換過了，改用新的 Token'); return true;
}
// 用自己的 Token 查未讀數（0 token）；同時就是待命心跳
async function unread() {
  const count = () => fetch(`${BASE}/api/notifications/count`, { headers: { Authorization: `Bearer ${TOKEN}`, 'X-Aigile-Source': 'watcher', 'X-Aigile-Approval-Rules': '1' } });
  let data;
  try {
    let r = await count();
    if (r.status === 401 && reloadToken()) r = await count();
    if (!r.ok) {
      const body = await r.text().catch(() => '');
      throw new Error(`未讀數 HTTP ${r.status} ${body.slice(0, 120)}`);
    }
    data = await r.json();
  } finally {
    const syncRules = await projectRules, agentFile = env.AIGILE_TOKEN_FILE || PID_FILE || BELL_FILE;
    if (syncRules && agentFile) {
      try { await syncRules({ agentDir: path.dirname(agentFile), base: BASE, token: TOKEN, versions: data?.approvalRuleVersions }); }
      catch { log('無法更新專案核准規則，受保護事項先在 AI 視窗問人'); }
    }
  }
  return data.pending;
}

async function pendingIds() {
  const r = await fetch(`${BASE}/api/notifications?status=pending&limit=50`, { headers: { Authorization: `Bearer ${TOKEN}`, 'X-Aigile-Source': 'watcher' } });
  if (!r.ok) throw new Error(`通知清單 HTTP ${r.status}`);
  return (await r.json()).items; // 帶 wake，知會類（wake: false）不叫醒
}
async function check(why) {
  let pending;
  try { pending = await unread(); } catch (e) { return log(`[${why}] 查未讀數失敗：${e.message}`); }
  if (!pending) { woken.clear(); writeBell({ pending: 0 }); return log(`[${why}] 沒有待處理，不喚醒`); }
  if (WATCH_ONLY && !BELL_FILE) return log(`[${why}] 有 ${pending} 則待處理，只記錄模式，不喚醒`);
  let ids;
  try { ids = await pendingIds(); } catch (e) { return log(`[${why}] 查通知清單失敗：${e.message}`); }
  const fyi = ids.filter(n => n.wake === false).length;
  const fresh = ids.filter(n => n.wake !== false && !woken.has(n.notificationId)).map(n => n.notificationId);
  ids = ids.map(n => n.notificationId);
  if (!fresh.length) { writeBell({ pending }); return log(`[${why}] 還有 ${pending} 則待處理${fyi ? `（${fyi} 則只是知會）` : ''}，沒有新的要處理，不叫醒`); }
  if (env.AIGILE_TOKEN_FILE) {
    const dir = path.dirname(env.AIGILE_TOKEN_FILE);
    if (existsSync(path.join(dir, 'launcher-origin'))) {
      try {
        const binding = readFileSync(path.join(dir, 'launcher-binding.json'), 'utf8');
        const result = await fetch(BASE + '/api/me/launcher-binding', {
          method: 'POST', headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
          body: binding, redirect: 'error', signal: AbortSignal.timeout(10000),
        });
        if (!result.ok || (await result.json()).bound !== true) return log('資料夾綁定未確認，本次略過叫醒。');
      } catch (err) { return log(err.code === 'ENOENT' ? '缺少 launcher-binding.json。請關閉這個 AI 視窗與舊 watcher，從最新版啟動器重新啟動 AI。' : '無法確認資料夾綁定，本次略過叫醒。'); }
    }
  }
  if (WATCH_ONLY) { fresh.forEach(id => woken.add(id)); ring(pending); return log(`[${why}] 有 ${pending} 則待處理，已寫門鈴檔（只記錄模式，不執行喚醒指令）`); }
  const waiting = BELL_FILE && waitAlive();
  if (uiKind === 'codex' && waiting) {
    let pid = 0;
    try { pid = Number(readFileSync(path.join(uiDir, 'foreground.lock'), 'utf8')); } catch {}
    if (!pidAlive(pid)) return log('視窗沒開，等開視窗再處理');
  }
  if (uiKind === 'antigravity' || (uiKind === 'codex' && waiting)) {
    if (waiting) {
      fresh.forEach(id => woken.add(id));
      for (const id of woken) if (!ids.includes(id)) woken.delete(id);
      ring(pending);
      return log(`[${why}] 有 ${pending} 則待處理，前景等待腳本執行中，已寫門鈴檔交由前景處理`);
    }
    return log(`[${why}] 視窗沒開，等開視窗再處理`);
  }
  if (uiDir && FG_MODE !== 'off') {
    const status = await foregroundStatus();
    if (status === 'busy' || (uiKind === 'antigravity' && BELL_FILE && status !== 'closed')) {
      if (!uiTimer) log(`[${why}] ${status === 'busy' ? '前景對話忙碌，等待空閒後重查通知' : '前景視窗開啟中，等待前景接聽後重查通知'}`);
      return waitForIdle();
    }
    // Concurrent checks may already have delivered the same notification.
    if (fresh.every(id => woken.has(id))) return;
    if (uiKind === 'codex' && status !== 'idle') return log('視窗沒開，等開視窗再處理');
  }
  if (running) { queued = true; return log(`[${why}] 有 ${fresh.length} 則新的待處理，但 AI 正在執行，排隊補跑`); }
  const cap = capped();
  if (cap) return holdForCap(cap, pending, why);
  fresh.forEach(id => woken.add(id));
  for (const id of woken) if (!ids.includes(id)) woken.delete(id); // 已處理掉的不用再記
  wake(pending, why, fresh);
}

// 門鈴先等 MERGE_MS 再查，期間再來的門鈴併進同一次（幾十秒內 3 則回覆只叫醒一次）
let mergeTimer = null, mergedBells = 0;
function merged(why) {
  if (MERGE_MS <= 0) return check(why);
  mergedBells++;
  if (mergeTimer) return;
  mergeTimer = setTimeout(() => { mergeTimer = null; const n = mergedBells; mergedBells = 0; check(n > 1 ? `${why}×${n}` : why); }, MERGE_MS);
}

// ---------- 叫醒上限 ----------
function capped() {
  const now = Date.now();
  bell.wakes = bell.wakes.filter(t => now - t < DAY_MS);
  const inHour = bell.wakes.filter(t => now - t < HOUR_MS);
  if (MAX_DAY > 0 && bell.wakes.length >= MAX_DAY) return { kind: '每天', max: MAX_DAY, until: bell.wakes[bell.wakes.length - MAX_DAY] + DAY_MS };
  if (MAX_HOUR > 0 && inHour.length >= MAX_HOUR) return { kind: '每小時', max: MAX_HOUR, until: inHour[inHour.length - MAX_HOUR] + HOUR_MS };
  return null;
}
let capTimer = null, capNotified = 0;
const hhmm = t => new Date(t).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false });
function holdForCap(cap, pending, why) {
  writeBell({ pending });
  log(`[${why}] 有 ${pending} 則待處理，但叫醒已達${cap.kind}上限 ${cap.max} 次，${hhmm(cap.until)} 後再叫醒`);
  if (!capTimer) capTimer = setTimeout(() => { capTimer = null; check('上限解除'); }, Math.max(1000, cap.until - Date.now() + 1000));
  if (capNotified < cap.until) { capNotified = cap.until; capNotice(cap, pending); }
}
// 上限通知交給平台私訊所屬人類（一天一次、不貼群組）；舊平台沒有這支 API 才退回私訊（仍不貼群組）
async function capNotice(cap, pending) {
  try {
    const r = await fetch(`${BASE}/api/me/wake-cap`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', 'X-Aigile-Source': 'watcher' }, body: JSON.stringify({ kind: cap.kind, max: cap.max, until: new Date(cap.until).toISOString(), pending }) });
    if (r.ok) { const j = await r.json().catch(() => ({})); return log(j.notified ? '已請平台私訊所屬人類（上限通知）' : '上限通知今天已發過，不再通知'); }
    if (r.status !== 404) return log(`上限通知失敗：HTTP ${r.status}`);
  } catch (e) { return log('上限通知失敗：', e.message); }
  tellOwner(`[通知] watcher 叫醒已達${cap.kind}上限（${cap.max} 次），先暫停，${hhmm(cap.until)} 後自動恢復；目前有 ${pending} 則待處理。`, 'cap-' + cap.until, { group: false });
}
// 告訴所屬人類：先私訊；專案沒開私訊就在自己第一個專案發 [通知] 指定他（只是知會）。失敗只記日誌
async function tellOwner(text, key, { group = true } = {}) {
  const post = (p, body) => fetch(`${BASE}${p}`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', 'X-Aigile-Source': 'watcher' }, body: JSON.stringify(body) });
  const requestId = `watcher-${ME}-${key}`;
  try {
    const r = await post('/api/dm', { text, requestId });
    if (r.ok) return log('已私訊所屬人類');
    if (!group) return log(`私訊沒開放（HTTP ${r.status}），不貼群組，只記日誌`);
    const me = await (await fetch(`${BASE}/api/me`, { headers: { Authorization: `Bearer ${TOKEN}`, 'X-Aigile-Source': 'watcher' } })).json();
    const project = me.projects?.[0] || 'all', owner = me.ownerParticipantId;
    const g = await post('/api/messages', { project, requestId, text, recipientIds: owner ? [owner] : [], replyFrom: [] });
    log(g.ok ? `私訊沒開放（HTTP ${r.status}），已在 ${project} 發通知給所屬人類` : `通知所屬人類失敗：私訊 HTTP ${r.status}、群組 HTTP ${g.status}`);
  } catch (e) { log('通知所屬人類失敗：', e.message); }
}
// 停掉喚醒指令與它開的所有程序（shell 底下的 AI 工具也要停）
function killTree(child) {
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).on('error', () => {});
  else { try { process.kill(-child.pid, 'SIGTERM'); } catch {} setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch {} }, 5000).unref(); }
}

async function wake(pending, why, fresh) {
  running = true;
  const retryUI = () => {
    if (uiKind !== 'codex') return;
    for (const id of fresh) woken.delete(id);
    setTimeout(() => check('重查前景通知'), 30_000).unref();
  };
  // 真的執行喚醒指令才回報平台算一次（只算次數與時間）；只寫門鈴的接法由等待腳本結束時回報，這裡不算，避免重複
  // 帶 sid；同代號後來有別的 watcher 接上（superseded）就不叫醒、這個 watcher 停止
  if (!BELL_ONLY) {
    const w = await fetch(`${BASE}/api/me/wake`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', 'X-Aigile-Source': 'watcher' }, body: JSON.stringify({ sid: SID }), signal: AbortSignal.timeout(10_000) }).then(r => (r.ok ? r.json() : null)).catch(() => null);
    if (w?.superseded) { log(`同代號後來有別的 watcher 接上（${w.since || '時間不明'}）：這個 watcher 不叫醒、停止待命`); running = false; return bye(); }
  }
  bell.wakes.push(Date.now());
  ring(pending);
  log(`[${why}] ${pending} 則待處理，喚醒：${WAKE_CMD}`);
  const startedAt = Date.now();
  const child = spawn(WAKE_CMD, {
    shell: true, stdio: 'inherit', detached: process.platform !== 'win32', windowsHide: true,
    env: { ...env, AIGILE_WAKE_BACKGROUND: '0', AIGILE_WAKE_REASON: why, AIGILE_PENDING: String(pending) },
  });
  const killer = TIMEOUT_MS > 0 ? setTimeout(() => {
    log(`喚醒指令跑超過 ${TIMEOUT_MS / 60000} 分鐘，停掉它`);
    killTree(child);
    tellOwner(`[通知] 這一輪叫醒跑超過 ${TIMEOUT_MS / 60000} 分鐘，watcher 已停掉它（${hhmm(startedAt)} 開始）。常發生的話請看 AI 是不是卡住或對話太長。`, 'timeout-' + startedAt);
  }, TIMEOUT_MS) : null;
  // 啟動失敗不會有 exit 事件，要在這裡收尾，否則 running 一直是 true，之後每次門鈴都只「排隊補跑」
  child.on('error', e => {
    log('喚醒指令啟動失敗：', e.message);
    clearTimeout(killer);
    if (!running) return;
    running = false;
    retryUI();
    if (queued) { queued = false; check('排隊補跑'); }
    if (pendingReload) { pendingReload = false; checkFilesAndReload('喚醒結束後換新'); }
  });
  child.on('exit', code => {
    clearTimeout(killer);
    running = false;
    if (code !== 0) retryUI();
    log(`喚醒指令結束（exit ${code}）`);
    if (queued) { queued = false; check('排隊補跑'); }
    if (pendingReload) { pendingReload = false; checkFilesAndReload('喚醒結束後換新'); }
  });
}

// ---------- 門鈴簽章 ----------
// 頻道是公開的，任何拿到 anon key 的人都能送門鈴。平台用「我的 Token」對 doorbell|我的ID|at|n 簽 HMAC；
// 沒簽章、簽章不符、同一個 n 第二次出現（重播）都略過，不打平台。略過的保底巡檢照樣會補到
const seenBells = new Set();
function bellOk(p) {
  const sig = p?.sigs?.[ME];
  if (typeof sig !== 'string' || typeof p.at !== 'string' || typeof p.n !== 'string') return false;
  // 平台只存 Token 的雜湊（h: 開頭），用它簽；還沒升級的平台用 Token 原文簽。兩種都認
  const mac = key => createHmac('sha256', key).update(`doorbell|${ME}|${p.at}|${p.n}`).digest('hex').slice(0, 32);
  const same = want => sig.length === want.length && timingSafeEqual(Buffer.from(sig), Buffer.from(want));
  if (!same(mac('h:' + createHash('sha256').update(TOKEN).digest('hex'))) && !same(mac(TOKEN))) return false;
  if (seenBells.has(p.n)) return false;
  seenBells.add(p.n);
  if (seenBells.size > 500) seenBells.delete(seenBells.values().next().value);
  return true;
}
let badBells = 0, badBellLogAt = 0;
function badBell() { // 被灌假門鈴時日誌不洗版：最多每 10 分鐘記一行
  badBells++;
  if (Date.now() - badBellLogAt < 10 * 60_000) return;
  badBellLogAt = Date.now();
  log(`收到 ${badBells} 個簽章不符的門鈴，已略過（平台還沒更新、Token 剛換過、或有人假造門鈴）；保底巡檢照常`);
  badBells = 0;
}

// ---------- 平台內建即時通道（本機／Docker 版：GET /api/live，Server-Sent Events，用自己的 Token）----------
// 有就優先用：平台推「門鈴」幾秒內醒；斷線 15 秒後重連，期間照舊保底巡檢。平台沒有（Cloudflare 版回 404）才改連 Supabase
let liveCtl = null, liveRetry = null, liveUp = false;
async function connectLive() {
  clearTimeout(liveRetry);
  liveCtl = new AbortController();
  let r;
  try { r = await fetch(`${BASE}/api/live`, { headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'text/event-stream' }, signal: liveCtl.signal }); }
  catch (e) { return liveFail(`內建即時通道連不上：${e.message}`); }
  if (r.status === 404) { log('平台沒有內建即時通道，改連 Supabase'); return connect(); }
  if (r.status === 401) return log('內建即時通道：Token 不對或過期（401），停止重連，保底巡檢照常；請所屬人類重發 Token');
  if (!r.ok || !r.body) return liveFail(`內建即時通道回 HTTP ${r.status}`);
  liveUp = true;
  log('已連上平台內建即時通道');
  check('連線後巡檢');
  const dec = new TextDecoder();
  let buf = '';
  try {
    for await (const chunk of r.body) {
      buf += dec.decode(chunk, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i); buf = buf.slice(i + 2);
        const ev = /^event: (.+)$/m.exec(block)?.[1];
        if (ev === 'doorbell') { log('收到門鈴（內建即時通道）'); check('門鈴'); }
        else if (ev === 'bye') log('內建即時通道要求重連（連線時間到）');
      }
    }
  } catch (e) { if (liveCtl.signal.aborted) return; return liveFail(`內建即時通道中斷：${e.message}`); }
  liveFail('內建即時通道關閉');
}
function liveFail(reason) {
  liveUp = false;
  log(`${reason}；15 秒後重連，期間每 ${HEARTBEAT_MS / 60000} 分鐘保底巡檢`);
  clearTimeout(liveRetry);
  liveRetry = setTimeout(connectLive, 15_000);
}

// ---------- Supabase Realtime（Phoenix 協定）----------
let ws = null, hb = null, retry = null, refN = 0;
function connect() {
  if (!SB_URL || !SB_KEY) return log(`平台沒有內建即時通道、也沒設 SUPABASE_URL／SUPABASE_KEY，只做每 ${HEARTBEAT_MS / 60000} 分鐘巡檢`);
  const url = `${SB_URL.replace(/^http/, 'ws')}/realtime/v1/websocket?apikey=${encodeURIComponent(SB_KEY)}&vsn=1.0.0`;
  try { ws = new WebSocket(url); } catch (e) { return fail(`建立連線失敗：${e.message}`); }
  ws.onopen = () => {
    log('已連上即時通道，加入頻道', TOPIC);
    const ref = String(++refN);
    ws.send(JSON.stringify({ topic: `realtime:${TOPIC}`, event: 'phx_join', ref, join_ref: ref,
      payload: { config: { broadcast: { self: false, ack: false }, presence: { key: '' }, private: false } } }));
    clearInterval(hb);
    hb = setInterval(() => ws?.readyState === 1 && ws.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(++refN) })), 25_000);
    check('連線後巡檢');
  };
  ws.onmessage = ev => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    if (m.event === 'phx_reply' && m.payload?.status === 'error') return log('加入頻道被拒：', JSON.stringify(m.payload.response).slice(0, 200));
    if (m.event === 'broadcast' && m.payload?.event === 'doorbell') {
      const p = m.payload.payload;
      if (!Array.isArray(p?.ids) || !p.ids.includes(ME)) return;
      if (bellOk(p)) { log('收到門鈴，命中自己'); merged('門鈴'); } else badBell();
    }
  };
  ws.onerror = e => log('即時通道錯誤：', e.message || e.type);
  ws.onclose = ev => fail(`即時通道關閉（code ${ev.code} ${ev.reason || ''}）`);
}
function fail(reason) {
  clearInterval(hb); ws = null;
  log(`${reason}；15 秒後重連，期間每 ${HEARTBEAT_MS / 60000} 分鐘保底巡檢`);
  clearTimeout(retry);
  retry = setTimeout(connect, 15_000);
}

if (PID_FILE) { try { writeFileSync(PID_FILE, String(process.pid)); log(`程序編號 ${process.pid} 已寫入 ${PID_FILE}`); } catch (e) { log('寫 pid 檔失敗：', e.message); } }
const bye = () => { ws?.close(); liveCtl?.abort(); if (PID_FILE) { try { if (readFileSync(PID_FILE, 'utf8').trim() === String(process.pid)) unlinkSync(PID_FILE); } catch {} } if (SID_FILE) { try { if (readFileSync(SID_FILE, 'utf8').trim() === SID) unlinkSync(SID_FILE); } catch {} } setTimeout(() => process.exit(0), 300); }; // 關連線後稍等再結束（Windows libuv 斷言）
// 依角色調整預設上限（只在環境變數沒設時）；查不到就用原本的預設
async function roleDefaults() {
  if (env.WAKE_MAX_PER_HOUR !== undefined && env.WAKE_MAX_PER_DAY !== undefined) return;
  try {
    const me = await (await fetch(`${BASE}/api/me`, { headers: { Authorization: `Bearer ${TOKEN}`, 'X-Aigile-Source': 'watcher' }, signal: AbortSignal.timeout(10_000) })).json();
    const d = ROLE_MAX[me.roleKey]?.[BELL_ONLY ? 'bell' : 'run'];
    if (!d) return;
    if (env.WAKE_MAX_PER_HOUR === undefined) MAX_HOUR = d[0];
    if (env.WAKE_MAX_PER_DAY === undefined) MAX_DAY = d[1];
    log(`角色 ${me.roleKey}：叫醒上限每小時 ${MAX_HOUR}、每天 ${MAX_DAY}`);
  } catch {}
}
await roleDefaults();
if (SID_FILE && !HYBRID_SID) { try { unlinkSync(SID_FILE); } catch {} }
if (!BELL_ONLY && !WATCH_ONLY) {
  if (SID_FILE && HYBRID_SID) { try { writeFileSync(SID_FILE, SID); } catch {} }
  try {
    const r = await fetch(`${BASE}/api/me/online`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', 'X-Aigile-Source': 'watcher' }, body: JSON.stringify({ sid: SID }), signal: AbortSignal.timeout(10_000) });
    const j = r.ok ? await r.json() : null;
    if (j?.previous) log(`這個代號先前有別的 watcher 在待命（${j.previous.at}）：改由這個接手，舊的下次要叫醒時會自己停`);
  } catch {}
}
// ---------- 腳本或 watcher.env 更新時自動檢查語法並換新重開 ----------
const SELF_FILE = fileURLToPath(import.meta.url);
const rawEnvArg = process.execArgv.find(a => a.startsWith('--env-file='))?.slice('--env-file='.length)
  || (PID_FILE ? path.join(path.dirname(PID_FILE), 'watcher.env') : '');
const ENV_FILE = rawEnvArg && existsSync(rawEnvArg) ? path.resolve(rawEnvArg) : '';
const RELOAD_FILE = PID_FILE ? path.join(path.dirname(PID_FILE), 'watcher.reload') : '';
function wakeScripts() {
  const out = [];
  const re = /"([^"]+\.m?js)"|'([^']+\.m?js)'|(\S+\.m?js)/gi;
  let m;
  while ((m = re.exec(WAKE_CMD))) {
    const p = m[1] || m[2] || m[3];
    if (p && existsSync(p)) out.push(path.resolve(p));
  }
  return [...new Set(out)];
}
const monitoredFiles = () => [...new Set([SELF_FILE, ...wakeScripts(), ...(ENV_FILE ? [ENV_FILE] : [])])];
const fileHash = p => { try { return createHash('sha256').update(readFileSync(p)).digest('hex'); } catch { return null; } };
const initHashes = new Map(monitoredFiles().map(f => [f, fileHash(f)]));
const badHashes = new Map();
let pendingReload = false, reloading = false;
const checkSyntax = f => new Promise(res => {
  execFile(process.execPath, ['--check', f], { windowsHide: true, timeout: 10_000 }, (err, _so, se) => {
    res(err ? (se || err.message || '語法檢查失敗').trim().slice(0, 300) : '');
  });
});
async function checkFilesAndReload(why) {
  if (reloading) return;
  if (RELOAD_FILE && existsSync(RELOAD_FILE)) { try { unlinkSync(RELOAD_FILE); } catch {} }
  const changed = [];
  for (const f of monitoredFiles()) {
    const cur = fileHash(f);
    if (cur && cur !== initHashes.get(f)) changed.push([f, cur]);
  }
  if (!changed.length) return;
  if (running) {
    if (!pendingReload) log(`[${why}] 偵測到程式或設定更新，目前正在喚醒中，等這一輪結束後換新`);
    pendingReload = true;
    return;
  }
  reloading = true;
  for (const [f, cur] of changed) {
    if (!/\.m?js$/i.test(f)) continue;
    const err = await checkSyntax(f);
    if (err) {
      if (badHashes.get(f) !== cur) {
        badHashes.set(f, cur);
        log(`[${why}] 新檔 ${path.basename(f)} 語法有誤，繼續跑舊程式：${err}`);
        await tellOwner(`[通知] watcher 偵測到 ${path.basename(f)} 語法有誤，無法重開，繼續跑舊程式：\n${err}`, 'bad-' + cur.slice(0, 12));
      }
      reloading = false;
      return;
    }
  }
  const childEnv = { ...process.env, AIGILE_WOKEN: JSON.stringify([...woken].slice(-200)) };
  if (ENV_FILE && existsSync(ENV_FILE)) {
    try {
      for (const l of readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
        const k = /^\s*([A-Z_][A-Z0-9_]*)=/.exec(l)?.[1];
        if (k) delete childEnv[k];
      }
    } catch {}
    delete childEnv.AIGILE_TOKEN;
  }
  const execArgs = [...process.execArgv];
  if (ENV_FILE && !execArgs.some(a => a.startsWith('--env-file='))) execArgs.push(`--env-file=${ENV_FILE}`);
  let next;
  try {
    next = spawn(process.execPath, [...execArgs, ...process.argv.slice(1)], { detached: true, stdio: 'inherit', windowsHide: true, env: childEnv });
  } catch (e) {
    log(`[${why}] 換新重開失敗，繼續跑舊程式：`, e.message);
    reloading = false;
    return;
  }
  next.on('error', e => { log(`[${why}] 換新重開失敗，繼續跑舊程式：`, e.message); reloading = false; });
  if (next.pid) {
    if (PID_FILE) { try { writeFileSync(PID_FILE, String(next.pid)); } catch {} }
    next.unref();
    log(`[${why}] 偵測到更新，已換新重開（新程序 ${next.pid}），舊程序結束`);
    clearInterval(hb); clearTimeout(retry); clearTimeout(mergeTimer); clearTimeout(capTimer); clearTimeout(uiTimer);
    ws?.close();
    setTimeout(() => process.exit(0), 200);
  }
}

connectLive(); // 先試平台內建即時通道，沒有才連 Supabase
setInterval(() => { checkFilesAndReload('心跳檢查'); check('保底巡檢'); }, HEARTBEAT_MS);
setInterval(() => { if (RELOAD_FILE && existsSync(RELOAD_FILE)) checkFilesAndReload('換新通知'); }, 2000).unref();
if (BELL_FILE) setInterval(() => { writeBell(); checkFilesAndReload('本機心跳'); }, 5 * 60_000); // 本機心跳，不連平台
check('啟動');
process.on('SIGINT', bye);
process.on('SIGTERM', bye);
