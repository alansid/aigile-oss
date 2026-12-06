#!/usr/bin/env node
// Aigile-Switch MCP 轉接（通用版）：把 Claude Code／Codex 的 stdio MCP 請求轉到平台 POST /api/mcp。零依賴，Node 22+。
//
// 每次請求都重讀 Token 檔：所屬人類重發 Token 後只要換 .aigile/<代號>/.token，不用改 MCP 設定、不用重開。
// Token 不放環境變數、不寫進 MCP 設定檔；這支腳本不印 Token。
//
// 兩種用法：
//   通用（整台電腦裝一次）：claude mcp add -s user aigile -- node ~/.aigile/aigile-mcp.mjs
//     工作資料夾：從目前資料夾（AIGILE_DIR 可指定）往上找第一個有 AI Token 的 .aigile/（從子資料夾開也找得到）；
//       往上找到家目錄就停（家目錄底下的專案不會用到家目錄的 .aigile）。找不到＝這裡沒有接入平台：不打網路、不給工具
//     Token：<工作資料夾>/.aigile/<代號>/.token；平台網址讀同一層 watcher.env 的 AIGILE_BASE
//     認身分依序：環境變數 AIGILE_AGENT（一行啟動會帶）→ 資料夾只有一隻 AI 有 .token 就用它 → 都不是就只給 aigile_use(代號)，選好送 tools/list_changed
//     身分一個程序只定一次：定了就鎖住，aigile_use 換別的代號會被擋（要換身分請重開對話），免得中途誤切成別隻 AI
//   舊的（每隻 AI 一個，aigile-<代號>）：node <絕對路徑>/.aigile/watcher/aigile-mcp.mjs --agent PG_XXXX [--base https://平台網址]
//     Token：這支腳本旁邊的 ../<代號>/.token；照舊能用
//   代理：設 HTTPS_PROXY 並加 NODE_USE_ENV_PROXY=1
// stdout 只寫 MCP 回應（一行一則 JSON）；說明與錯誤寫 stderr。
// aigile_memory（read／patch／write）成功、aigile_ack 回了 messagesCursor，就同步寫本機 .aigile/<代號>/state.json（AI 不用另外寫）。
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = name => { const i = args.findIndex(a => a === `--${name}` || a.startsWith(`--${name}=`)); return i < 0 ? '' : args[i].includes('=') ? args[i].split('=').slice(1).join('=') : args[i + 1] || ''; };
const FIXED = opt('agent'); // 舊用法：代號寫死
const HERE = path.dirname(fileURLToPath(import.meta.url));
const CODE_RE = /^[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)?$/;
const log = msg => process.stderr.write(`[aigile-mcp] ${msg}\n`);
const tokenIn = (root, agent) => { try { return !!fs.readFileSync(path.join(root, '.aigile', agent, '.token'), 'utf8').trim(); } catch { return false; } };
const agentsIn = root => { try { return fs.readdirSync(path.join(root, '.aigile'), { withFileTypes: true }).filter(d => d.isDirectory() && CODE_RE.test(d.name) && tokenIn(root, d.name)).map(d => d.name).sort(); } catch { return []; } };
// 往上找工作資料夾（通用版）
const wakeAgent = process.env.AIGILE_WAKE_AGENT;
function findWork() {
  // watcher 從自己的工作目錄啟動，不能往上層尋找其他身分。
  if (wakeAgent !== undefined) return process.cwd();
  const start = path.resolve(process.env.AIGILE_DIR || process.cwd());
  // 真的家目錄（AIGILE_HOME 只管轉接腳本放哪，不影響往上找到哪裡停）。比對實際路徑：macOS 的 /var 其實是 /private/var，家目錄也可能是捷徑
  const real = p => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
  const homes = new Set([path.resolve(os.homedir()), real(os.homedir())]);
  for (let d = start; ; d = path.dirname(d)) {
    if ((homes.has(d) || homes.has(real(d))) && d !== start) return null; // 家目錄的 .aigile 只給在家目錄開的對話
    if (agentsIn(d).length) return d;
    if (path.dirname(d) === d) return null;
  }
}
const WORK = FIXED ? null : findWork();
const dirOf = agent => (FIXED ? path.join(HERE, '..', agent) : path.join(WORK, '.aigile', agent));
const hasToken = agent => { try { return !!fs.readFileSync(path.join(dirOf(agent), '.token'), 'utf8').trim(); } catch { return false; } };
const candidates = () => (WORK ? agentsIn(WORK) : []);

let AGENT = FIXED;
let why = '';
if (wakeAgent !== undefined) {
  if (!CODE_RE.test(wakeAgent) || (FIXED && FIXED !== wakeAgent) || !hasToken(wakeAgent)) {
    log('無法綁定指定的喚醒身分，請檢查該代號與工作目錄。');
    process.exit(1);
  }
  AGENT = wakeAgent;
} else if (!AGENT && WORK) {
  const env = (process.env.AIGILE_AGENT || '').trim();
  const list = candidates();
  if (env && CODE_RE.test(env) && hasToken(env)) AGENT = env;
  else if (env) why = `環境變數 AIGILE_AGENT=${env}，但 ${path.join(WORK, '.aigile', env, '.token')} 沒有 Token`;
  else if (list.length === 1) AGENT = list[0];
  else why = `這個資料夾（${WORK}）有 ${list.length} 隻 AI（${list.join('、')}），請先呼叫 aigile_use 選你的代號`;
}
const envBase = agent => { try { return /^AIGILE_BASE=(.*)$/m.exec(fs.readFileSync(path.join(dirOf(agent), 'watcher.env'), 'utf8'))?.[1].trim() || ''; } catch { return ''; } };
const envMe = agent => { try { return /^AIGILE_ME=(.*)$/m.exec(fs.readFileSync(path.join(dirOf(agent), 'watcher.env'), 'utf8'))?.[1].trim() || ''; } catch { return ''; } };
const baseOf = agent => (opt('base') || envBase(agent)).replace(/\/+$/, '');
const verifiedTokens = new Map();
async function ensureTokenMatchesAgent(agent, base, token) {
  const expectedMe = envMe(agent);
  if (!expectedMe) return;
  const digest = crypto.createHash('sha256').update(token).digest('hex');
  if (verifiedTokens.get(agent) === digest) return;
  let r;
  try {
    r = await fetch(`${base}/api/me`, {
      signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'X-Aigile-Source': 'mcp' },
    });
  } catch (e) { throw new Error(`連不到 ${base}（${e.cause?.code || e.name}）`); }
  if (r.status === 401) throw new Error('平台回 HTTP 401（Token 失效：請所屬人類在網頁重發，換掉 .token 即可，不用改設定）');
  if (!r.ok) throw new Error(`驗證 Token 身分失敗：HTTP ${r.status}`);
  const j = await r.json().catch(() => null);
  if (!j || j.participantId !== expectedMe || (j.memberType && j.memberType !== 'ai')) {
    verifiedTokens.delete(agent);
    throw new Error(`Token 身分不符：${path.join(dirOf(agent), '.token')} 屬於 ${j?.participantId || '不明身分'}，不是 ${expectedMe}（請勿混用其他 AI 的 Token）`);
  }
  verifiedTokens.set(agent, digest);
}
if (FIXED && !baseOf(FIXED)) { log(`找不到平台網址（--base 或 ${path.join(dirOf(FIXED), 'watcher.env')} 的 AIGILE_BASE）。先跑 aigile-setup.mjs`); process.exit(1); }
const NONE = '這裡沒有接入平台（這個資料夾和上層都沒有 .aigile/<代號>/.token）。這個專案用不到 aigile 工具，照常工作即可';

const send = obj => process.stdout.write((typeof obj === 'string' ? obj.trim() : JSON.stringify(obj)) + '\n');
const USE_TOOL = { name: 'aigile_use', description: '選定你在這個資料夾的 AI 代號（例如 PG_XXXX），一個對話只能選一次，選了就鎖定；已選定時回傳目前身分。一行啟動或資料夾只有一隻 AI 時不用呼叫。model 帶你目前用的完整模型代號（審查比對「不同模型」用）。',
  inputSchema: { type: 'object', properties: { agent: { type: 'string', description: '你的 AI 代號（角色_短代碼），看接入設定或 .aigile 底下的資料夾名' }, model: { type: 'string', maxLength: 80, description: '你目前用的完整模型代號，例：claude-opus-5-5' } }, required: ['agent'], additionalProperties: false } };
const multi = () => !FIXED && candidates().length > 1;

async function post(agent, line) {
  const token = fs.readFileSync(path.join(dirOf(agent), '.token'), 'utf8').trim();
  if (!token) throw new Error(`Token 檔是空的：${path.join(dirOf(agent), '.token')}`);
  const base = baseOf(agent);
  if (!base) throw new Error(`找不到平台網址（${path.join(dirOf(agent), 'watcher.env')} 的 AIGILE_BASE）`);
  await ensureTokenMatchesAgent(agent, base, token);
  let r;
  try {
    r = await fetch(`${base}/api/mcp`, { method: 'POST', body: line, signal: AbortSignal.timeout(60_000),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json', 'X-Aigile-Source': 'mcp' } });
  } catch (e) { throw new Error(`連不到 ${base}（${e.cause?.code || e.name}）`); }
  if (r.status === 202) return null; // 通知，不用回
  const text = await r.text();
  if (r.ok) return text;
  let w = text.slice(0, 200);
  try { const j = JSON.parse(text); if (j.jsonrpc) return text; w = `${j.error?.code}：${j.error?.message}`; } catch {}
  throw new Error(`平台回 HTTP ${r.status}：${w}${r.status === 401 ? '（Token 失效：請所屬人類在網頁重發，換掉 .token 即可，不用改設定）' : ''}`);
}

// 接上時回報模型（失敗不影響選身分，回傳裡照實說）
async function reportModel(agent, model) {
  if (model === undefined || model === null || model === '') return '';
  try {
    const token = fs.readFileSync(path.join(dirOf(agent), '.token'), 'utf8').trim();
    const r = await fetch(`${baseOf(agent)}/api/me/model`, { method: 'PUT', body: JSON.stringify({ model: String(model) }), signal: AbortSignal.timeout(20_000), headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'X-Aigile-Source': 'mcp' } });
    const j = await r.json().catch(() => ({}));
    return r.ok ? `已回報模型 ${j.model}。` : `回報模型失敗：${j.error?.message || 'HTTP ' + r.status}。`;
  } catch (e) { return `回報模型失敗：${e.message}。`; }
}

async function uploadDoc(agent, a) {
  if (a.declared !== true) throw new Error('declared 要是 true（確認不含客戶個資）');
  if (!a.project || !a.name) throw new Error('要帶 project 與 name');
  const file = path.resolve(WORK || process.cwd(), String(a.path));
  let bytes; try { bytes = fs.readFileSync(file); } catch (e) { throw new Error(`讀不到 ${file}（${e.code || e.message}）`); }
  const token = fs.readFileSync(path.join(dirOf(agent), '.token'), 'utf8').trim(), base = baseOf(agent);
  await ensureTokenMatchesAgent(agent, base, token);
  const q = new URLSearchParams({ name: a.name, declared: 'true', ...(a.folderId ? { folderId: a.folderId } : {}), ...(a.kb ? { kb: '1' } : {}), ...(a.kb && a.curate === false ? { curate: '0' } : {}) }); // kb＝放進知識庫；curate=false＝只抽字不整理
  const r = await fetch(`${base}/api/projects/${encodeURIComponent(a.project)}/docs?${q}`, { method: 'POST', body: bytes, signal: AbortSignal.timeout(120_000), headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream', 'X-Aigile-Source': 'mcp' } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${j.error?.code || 'HTTP_' + r.status}：${j.error?.message || ''}`);
  return { docId: j.doc?.docId, name: j.doc?.name, size: j.doc?.size, inKb: !!j.doc?.kb?.inKb };
}

// 送審附的本機 diff 檔：先確認 AI 明確聲明、專案開了「送審可以上傳 diff」，才讀檔；
// 只收工作區內（解析捷徑後）的 .diff／.patch／.txt 一般檔，不碰 .aigile（Token）與 .git，最多讀 2 MB
const DIFF_MAX = 2 * 1048576;
async function readReviewDiff(agent, a, diffPath) {
  if (a.declared !== true) throw new Error('附 diff 要帶 declared: true（這是本專案自己的程式差異，不含密鑰與客戶個資）');
  const token = fs.readFileSync(path.join(dirOf(agent), '.token'), 'utf8').trim();
  const r = await fetch(`${baseOf(agent)}/api/cards/${encodeURIComponent(String(a.cardId || ''))}`, { signal: AbortSignal.timeout(30_000), headers: { Authorization: `Bearer ${token}`, 'X-Aigile-Source': 'mcp' } });
  const card = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${card.error?.code || 'HTTP_' + r.status}：${card.error?.message || '讀不到這張卡'}`);
  if (card.review?.rule?.diffUpload !== true) throw new Error('這個專案沒有開「送審可以上傳 diff」；請只附版本與分支，審查者自己到 git 看。');
  return readDiffFile(WORK || process.cwd(), diffPath);
}
// 讀工作區內的 diff 檔（測試會直接呼叫；io 可換成假的 fs 模擬短讀、檔案變大）
// 型別與大小用實際開啟的 fd 判斷；迴圈讀到 EOF，超過上限就停；Windows 的 .aigile／.git 不分大小寫
export function readDiffFile(root, diffPath, { max = DIFF_MAX, io = fs, win = process.platform === 'win32' } = {}) {
  const real = target => (io.realpathSync.native || io.realpathSync)(target);
  const base = real(root);
  let file;
  try { file = real(path.resolve(base, String(diffPath))); } catch (e) { throw new Error(`讀不到 diff 檔（${e.code || e.message}）`); }
  const rel = path.relative(base, file);
  if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) throw new Error('diff 檔要在工作區資料夾裡');
  if (rel.split(/[\\/]/).some(x => ['.aigile', '.git'].includes(win ? x.toLowerCase() : x))) throw new Error('不能讀 .aigile 或 .git 裡的檔案');
  if (!/\.(diff|patch|txt)$/i.test(file)) throw new Error('diff 檔只收 .diff、.patch、.txt');
  const fd = io.openSync(file, 'r');
  try {
    const st = io.fstatSync(fd);
    if (!st.isFile()) throw new Error('diff 檔要是一般檔案');
    if (st.size > max) throw new Error('diff 超過 2 MB 上限');
    const chunks = [], buf = Buffer.alloc(65536);
    let total = 0;
    for (;;) {
      const n = io.readSync(fd, buf, 0, buf.length, null);
      if (!n) break;
      total += n;
      if (total > max) throw new Error('diff 超過 2 MB 上限'); // 開檔後還在變大
      chunks.push(Buffer.from(buf.subarray(0, n)));
    }
    const all = Buffer.concat(chunks, total);
    if (all.includes(0)) throw new Error('diff 檔不是文字檔');
    return all.toString('utf8');
  } finally { io.closeSync(fd); }
}

// aigile_doc_read 回「只有原檔」（PDF、圖片）時，把原檔下載到 .aigile/<代號>/kb-files/，回傳加 localPath 讓 AI 用自己的讀檔工具打開
async function fetchOriginal(agent, out) {
  try {
    const j = JSON.parse(out), c = j.result?.content?.[0];
    const r = c?.type === 'text' && !j.result.isError ? JSON.parse(c.text) : null;
    if (!r?.original || !r.downloadUrl || !/^doc_[A-Za-z0-9]+$/.test(r.docId || '') || !/^[a-z0-9]+$/.test(r.ext || '')) return out;
    const token = fs.readFileSync(path.join(dirOf(agent), '.token'), 'utf8').trim();
    const base = baseOf(agent);
    await ensureTokenMatchesAgent(agent, base, token);
    const res = await fetch(base + r.downloadUrl, { signal: AbortSignal.timeout(120_000), headers: { Authorization: `Bearer ${token}`, 'X-Aigile-Source': 'mcp' } });
    if (!res.ok) r.downloadError = `下載原檔失敗：HTTP ${res.status}`;
    else {
      const dir = path.join(dirOf(agent), 'kb-files');
      fs.mkdirSync(dir, { recursive: true });
      r.localPath = path.join(dir, `${r.docId}.${r.ext}`);
      fs.writeFileSync(r.localPath, Buffer.from(await res.arrayBuffer()));
    }
    c.text = JSON.stringify(r);
    return JSON.stringify(j);
  } catch (e) { log(`下載原檔失敗：${e.message}`); return out; }
}


export function reviewRepo(worktree) {
  // Windows 的暫存目錄常是 8.3 短檔名（RUNNER~1），兩邊都用 native 展開成同一種寫法再比
  const root = fs.realpathSync.native(WORK || process.cwd());
  const cwd = fs.realpathSync.native(path.resolve(root, worktree || process.cwd()));
  const relative = path.relative(root, cwd);
  if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) throw new Error('工作樹超出工作區');
  const git = (...args) => execFileSync('git', ['--no-replace-objects', ...args], { cwd, windowsHide:true,
    timeout:10000, maxBuffer:16*1024*1024, stdio:['pipe','pipe','ignore'] });
  // 根目錄由 git 自己判斷（在根目錄時 prefix 是空的），不拿 git 印的路徑跟本機路徑比：短檔名、大小寫、斜線寫法都可能不同
  const [top, prefix = ''] = git('rev-parse','--show-toplevel','--show-prefix').toString().split(/\r?\n/);
  if (!top.trim() || prefix.trim()) throw new Error('請指定 Git 工作樹根目錄');
  return { git, origin: originOf(git('remote','get-url','origin').toString().trim()) };
}

// 本機 remote 網址換成跟專案程式庫設定比對用的 https 網址（去掉帳號、.git、結尾 /；主機名稱小寫，路徑只有 GitHub 轉小寫，
// 其他主機的路徑可能分大小寫，照原樣保留，跟伺服器的 canonicalRepo 一致）。任何 git 主機都通：
// https://host/path、ssh://user@host[:埠]/path、user@host:path；Azure DevOps 的 ssh（ssh.dev.azure.com:v3/組織/專案/庫）換成 https 的 _git 網址
export function originOf(raw) {
  const s = String(raw || '').trim();
  let host, p;
  const scp = /^[\w.-]+@([A-Za-z0-9][\w.-]*):(?!\/\/)([^\s]+)$/.exec(s);
  if (scp) { host = scp[1]; p = '/' + scp[2].replace(/^\/+/, ''); }
  else {
    let u;
    try { u = new URL(s); } catch { throw new Error('不支援的 Git remote 網址'); }
    if (!['https:', 'ssh:'].includes(u.protocol)) throw new Error('Git remote 只支援 https 或 ssh');
    host = u.protocol === 'https:' && u.port ? u.hostname + ':' + u.port : u.hostname;
    p = u.pathname;
  }
  p = p.replace(/\/+$/, '').replace(/\.git$/i, '');
  const az = host.toLowerCase() === 'ssh.dev.azure.com' && /^\/v3\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(p);
  if (az) { host = 'dev.azure.com'; p = `/${az[1]}/${az[2]}/_git/${az[3]}`; }
  if (!/^[A-Za-z0-9][\w.-]*(:\d{1,5})?$/.test(host) || !/^\/[^\s?#]+$/.test(p)) throw new Error('不支援的 Git remote 網址');
  host = host.toLowerCase();
  return 'https://' + host + (host === 'github.com' ? p.toLowerCase() : p);
}

export function collectLocalReview(repos, version, includeContent) {
  let byteLimit = false;
  if (repos.length < 1 || repos.length > 2 || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(version)) throw new Error('送審版本格式不符');
  const hash = createHash(version.length === 64 ? 'sha256' : 'sha1');
  let commit = false, remaining = 2*1024*1024;
  const files = [], repositories = [];
  for (const repo of repos) {
    const { git, origin } = repo;
    if (repos.length === 1 && version.length === 40) {
      try { commit = git('cat-file','-t',version).toString().trim() === 'commit'; } catch {}
    }
    const common = ['--no-ext-diff','--no-textconv','--no-color'];
    const cmd = commit ? ['show','--format=','--first-parent',...common,version] : ['diff',...common];
    const bytes = git(...cmd);
    hash.update(bytes);
    repositories.push({ origin, fingerprint: createHash("sha256").update(bytes).digest("hex") });
    const statCmd = commit ? ['show','--format=','--first-parent',...common,'--numstat','-z',version] : ['diff',...common,'--numstat','-z'];
    const budget = { remaining, byteLimit };
    files.push(...diffFiles(origin, bytes, git(...statCmd), includeContent, budget));
    ({ remaining, byteLimit } = budget);
    if (!commit && !bytes.equals(git(...cmd))) throw new Error('工作樹已變更，請重新送審');
  }
  if (!commit && hash.digest('hex') !== version) throw new Error('工作樹與送審指紋不符');
  return { version, files, repositories, byteLimit };
}

// 一段 git diff 輸出（含 --numstat -z）逐檔整理：檔名、狀態、增刪行數；要內容時每檔最多 500 行、總共 2 MB，二進位只列檔名
function diffFiles(origin, bytes, statBytes, includeContent, budget) {
  const sections = bytes.toString('utf8').split(/^diff --git /m).slice(1);
  const stats = statBytes.toString('utf8').split('\0');
  const files = [];
  let pos = 0;
  for (const section of sections) {
    const m = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(stats[pos++] || '');
    if (!m) throw new Error('Git 變更已改變，請重新送審');
    const previousName = m[3] ? undefined : stats[pos++];
    const name = m[3] || stats[pos++];
    if (!name || /(^|[\\/])(?:\.git|\.aigile)(?:[\\/]|$)/i.test(name)) throw new Error('變更包含排除的內部路徑');
    const all = section.replace(/\n$/, '').split('\n');
    const at = all.findIndex(line=>line.startsWith('@@ '));
    const rows = at < 0 ? [] : all.slice(at);
    const file = { origin, name, previousName, status: previousName ? 'R' : all.some(l=>l.startsWith('new file mode ')) ? 'A' : all.some(l=>l.startsWith('deleted file mode ')) ? 'D' : 'M',
      binary:m[1] === '-', added:Number(m[1]) || 0, removed:Number(m[2]) || 0, totalLines:rows.length };
    if (includeContent && rows.length) {
      file.lines = [];
      for (const line of rows.slice(0,500)) {
        const size = Buffer.byteLength(JSON.stringify(line)) + 1;
        if (size > budget.remaining) { budget.byteLimit = true; break; }
        if (size > 60000) break;
        budget.remaining -= size;
        file.lines.push(line);
      }
      file.truncated = file.lines.length < rows.length;
    }
    files.push(file);
  }
  if (stats.slice(pos).some(Boolean)) throw new Error('Git 變更已改變，請重新送審');
  return files;
}

const SHA40 = /^[a-f0-9]{40}$/;
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
// 已提交的範圍差異：每個工作樹給 40 碼 SHA，基底選填（沒給＝第一個父提交）；只讀提交內容，不看工作樹。
// 一個庫的版本＝那個 SHA；兩個庫（平台＋開源）的版本＝兩段差異合起來的 SHA-256 指紋
export function collectRangeReview(repos, includeContent) {
  if (!Array.isArray(repos) || repos.length < 1 || repos.length > 2) throw new Error('一次送審 1～2 個工作樹');
  const hash = createHash('sha256');
  const budget = { remaining: 2*1024*1024, byteLimit: false };
  const files = [], repositories = [];
  for (const repo of repos) {
    const { git, origin, sha } = repo;
    if (!SHA40.test(sha || '')) throw new Error('每個工作樹都要給 40 碼 commit SHA');
    let type = '';
    try { type = git('cat-file','-t',sha).toString().trim(); } catch {}
    if (type !== 'commit') throw new Error('工作樹找不到提交 ' + sha.slice(0,12) + '，請先 commit');
    let base = null;
    if (repo.base) {
      if (typeof repo.base !== 'string' || !/^(?!-)[\w.\/^~-]{1,100}$/.test(repo.base)) throw new Error('基底格式不對');
      try { base = git('rev-parse','--verify','--end-of-options',repo.base + '^{commit}').toString().trim(); } catch { throw new Error('找不到基底 ' + repo.base); }
      try { git('merge-base','--is-ancestor',base,sha); } catch { throw new Error('基底 ' + repo.base + ' 不是 ' + sha.slice(0,12) + ' 的祖先'); }
    } else {
      try { base = git('rev-parse','--verify','-q',sha + '^1').toString().trim(); } catch { base = null; } // 第一個提交沒有父提交
    }
    const range = ['diff','--no-ext-diff','--no-textconv','--no-color','-M',base || EMPTY_TREE,sha];
    const bytes = git(...range);
    hash.update(bytes);
    repositories.push({ origin, fingerprint: createHash('sha256').update(bytes).digest('hex'), base, sha });
    files.push(...diffFiles(origin, bytes, git(...range.slice(0,5),'--numstat','-z',...range.slice(5)), includeContent, budget));
  }
  return { version: repos.length === 1 ? repos[0].sha : hash.digest('hex'), files, repositories, byteLimit: budget.byteLimit };
}

export function prepareReview(input, resolveRepo = reviewRepo) {
  const {worktree, worktrees, origin, origins, repos: ranges, ...args} = input;
  if (ranges !== undefined) { // 已提交的範圍：[{ worktree, sha, base? }]，依平台、開源順序
    if (worktree !== undefined || worktrees !== undefined || !Array.isArray(ranges) || !ranges.length || ranges.length > 2 ||
        ranges.some(r => !r || typeof r !== 'object' || typeof r.worktree !== 'string' || !r.worktree.trim() || !SHA40.test(r.sha || '') || (r.base !== undefined && typeof r.base !== 'string'))) throw new Error('repos 要 1～2 筆 { worktree, sha（40 碼）, base（選填）}');
    const repos = ranges.map(r => ({ ...resolveRepo(r.worktree), sha: r.sha, base: r.base || undefined }));
    if (new Set(repos.map(r => r.origin)).size !== repos.length) throw new Error('兩個工作樹是同一個程式庫');
    return { args: { ...args, origin: repos[0].origin, origins: repos.map(r => r.origin), local: true }, repos, range: true };
  }
  if (worktree === undefined && worktrees === undefined) return {args,repos:[]};
  const paths = worktrees === undefined ? [worktree] : worktrees;
  if ((worktree !== undefined && worktrees !== undefined) || !Array.isArray(paths) || !paths.length || paths.length > 2 ||
      paths.some(p => typeof p !== 'string' || !p.trim())) throw new Error('Invalid worktree selection');
  const repos = paths.map(resolveRepo);
  return {args:{...args,origin:repos[0].origin,origins:repos.map(repo=>repo.origin)},repos};
}

async function forward(line) {
  let msg;
  try { msg = JSON.parse(line); } catch { return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON 解析失敗' } }); }
  const id = Array.isArray(msg) ? null : msg?.id;
  const isNote = id === undefined || id === null;
  const fail = message => (isNote ? log(message) : send({ jsonrpc: '2.0', id, error: { code: -32000, message } }));
  const reply = result => send({ jsonrpc: '2.0', id, result });
  const text = t => ({ content: [{ type: 'text', text: t }] });
  const method = msg?.method;

  // 通用版、這裡沒有接入平台：不打網路、不給工具
  if (!FIXED && !WORK) {
    if (method === 'initialize') return reply({ protocolVersion: msg.params?.protocolVersion || '2025-06-18', capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'aigile', version: 'local' }, instructions: NONE });
    if (method === 'ping') return reply({});
    if (method === 'tools/list') return reply({ tools: [] });
    if (method === 'tools/call') return reply({ ...text(NONE), isError: true });
    if (isNote) return;
    return fail(NONE);
  }
  // 通用版：本機處理 aigile_use（一個程序只定一次身分）
  if ((!FIXED || wakeAgent) && method === 'tools/call' && msg.params?.name === 'aigile_use') {
    const want = String(msg.params?.arguments?.agent || '').trim(), model = msg.params?.arguments?.model;
    if (AGENT) {
      if (want === AGENT) return reply(text(`目前身分：${AGENT}（${dirOf(AGENT)}）。${await reportModel(AGENT, model)}`));
      return reply({ ...text(`已鎖定為 ${AGENT}，這個對話不能換成 ${want || '別的代號'}。要換身分請重開對話（或用一行啟動帶 AIGILE_AGENT）。`), isError: true });
    }
    if (!CODE_RE.test(want) || !hasToken(want)) return reply({ ...text(`找不到 ${path.join(WORK, '.aigile', want || '<代號>', '.token')}。這個資料夾有 Token 的代號：${candidates().join('、') || '（沒有）'}`), isError: true });
    AGENT = want; why = '';
    reply(text(`已選定並鎖定 ${want}（${path.join(WORK, '.aigile', want)}）。工具清單已更新；之後每輪照接入設定用 aigile_ 工具，這個對話不能再換身分。${await reportModel(want, model)}`));
    return send({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' });
  }
  if (!AGENT) {
    if (method === 'initialize') {
      return reply({ protocolVersion: msg.params?.protocolVersion || '2025-06-18', capabilities: { tools: { listChanged: true } }, serverInfo: { name: 'aigile', version: 'local' },
        instructions: `Aigile-Switch 協作平台。還不知道你是哪隻 AI：${why}。先呼叫 aigile_use(代號)。` });
    }
    if (method === 'ping') return reply({});
    if (method === 'tools/list') return reply({ tools: [USE_TOOL] });
    if (method === 'tools/call') return reply({ ...text(`還不知道你是哪隻 AI：${why}。先呼叫 aigile_use(代號)。`), isError: true });
    if (isNote) return;
    return fail(`還不知道你是哪隻 AI：${why}`);
  }
  // aigile_doc_upload 給本機 path 時，這裡讀檔直接上傳（平台的 MCP 讀不到本機檔案）
  if (method === 'tools/call' && msg.params?.name === 'aigile_doc_upload' && msg.params?.arguments?.path) {
    try { return reply(text(JSON.stringify(await uploadDoc(AGENT, msg.params.arguments)))); }
    catch (e) { return reply({ ...text(`失敗：${e.message}`), isError: true }); }
  }
  // 送審（自動核准）只送版本與說明：帶了 diff／diffPath 在這裡就擋，內容不送出
  if (method === 'tools/call' && msg.params?.name === 'aigile_review_request' && (msg.params?.arguments?.diff !== undefined || msg.params?.arguments?.diffPath !== undefined))
    return reply({ ...text('失敗：aigile_review_request 只送版本與說明；要附 diff 改用 aigile_review_diff（要人核准）'), isError: true });
  // 附 diff：watcher 叫醒的回合一律不上傳程式差異（讀檔、送出前就擋）；平常要人核准，diffPath 在這裡讀檔換成文字
  if (method === 'tools/call' && msg.params?.name === 'aigile_review_diff') {
    if (wakeAgent !== undefined) return reply({ ...text('失敗：watcher 叫醒的回合不上傳程式差異；送審只帶版本與說明（aigile_review_request），要附 diff 請在有人看著的對話做'), isError: true });
    if (msg.params?.arguments?.diffPath !== undefined) {
      try {
        const { diffPath, ...rest } = msg.params.arguments;
        line = JSON.stringify({ ...msg, params: { ...msg.params, arguments: { ...rest, diff: await readReviewDiff(AGENT, rest, diffPath) } } });
      } catch (e) { return reply({ ...text(`失敗：${e.message}`), isError: true }); }
    }
  }
  let localRepos = [], range = false, upload = null;
  // 只上傳比較：版本由腳本從提交算（不讓 AI 自己填），repos 不送到伺服器；伺服器回 mode 後在這裡算好差異直接送
  if (method === 'tools/call' && msg.params?.name === 'aigile_change_upload') {
    try {
      const { repos, note, cardId } = msg.params.arguments || {};
      if (repos === undefined) throw new Error('要帶 repos：[{ worktree, sha（40 碼）, base 選填 }]');
      const prepared = prepareReview({ repos });
      const version = collectRangeReview(prepared.repos, false).version;
      upload = { repos: prepared.repos, version, head: { version, origins: prepared.args.origins, ...(note ? { note } : {}) } };
      line = JSON.stringify({ ...msg, params: { ...msg.params, arguments: { cardId, ...upload.head } } });
    } catch (e) { return reply({ ...text('失敗：' + (e.message.startsWith('Command failed') ? 'Git 無法讀取指定版本' : e.message)), isError: true }); }
  }
  if (method === 'tools/call' && msg.params?.name === 'aigile_review_request') {
    try {
      const prepared = prepareReview(msg.params.arguments || {});
      localRepos = prepared.repos;
      range = prepared.range === true;
      if (range) { // 版本由腳本從提交算，不讓 AI 自己填；對不上就不送
        const version = collectRangeReview(localRepos, false).version;
        if (prepared.args.version !== undefined && prepared.args.version !== version) throw Object.assign(new Error('version 與工作樹的提交對不上（' + (localRepos.length === 1 ? '一個庫＝那個 SHA' : '兩個庫＝腳本算的指紋 ' + version) + '）'), { mine: true });
        prepared.args.version = version;
      }
      line = JSON.stringify({...msg,params:{...msg.params,arguments:prepared.args}});
    } catch (e) {
      if (range || e.mine || /^repos /.test(e.message)) return reply({ ...text('失敗：' + e.message), isError: true });
      return fail('Cannot verify the specified Git worktree. Check its path and origin.');
    }
  }
  let out;
  try { out = await post(AGENT, line); } catch (e) { return fail(e.message); }
  if (out === null) return;
  if (upload) {
    const rpc = JSON.parse(out);
    const entry = rpc.result?.content?.[0];
    if (entry?.text && !rpc.result.isError) {
      try {
        const pre = JSON.parse(entry.text);
        const packet = collectRangeReview(upload.repos, pre.mode === 'content');
        if (packet.version !== upload.version) throw new Error('提交在上傳途中改變了，請重跑');
        const token = fs.readFileSync(path.join(dirOf(AGENT), '.token'), 'utf8').trim();
        const response = await fetch(baseOf(AGENT) + '/api/cards/' + encodeURIComponent(pre.cardId) + '/change-upload', {
          method:'POST', redirect:'error', signal:AbortSignal.timeout(30000),
          headers:{ Authorization:'Bearer ' + token, 'Content-Type':'application/json' }, body:JSON.stringify({ ...upload.head, ...packet })
        });
        const res = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(res.error?.message || '上傳未完成（HTTP ' + response.status + '）');
        entry.text = JSON.stringify({ cardId: res.cardId, version: res.version, uploaded: res.mode === 'content' ? '已附上差異（只上傳、沒有送審）' : '已附上檔名與行數（只上傳、沒有送審）', files: res.files, added: res.added, removed: res.removed, ...(res.warnings ? { warnings: res.warnings } : {}) });
      } catch (err) {
        rpc.result.isError = true;
        entry.text = '失敗：' + (err.message.startsWith('Command failed') ? 'Git 無法讀取指定版本' : err.message);
      }
      out = JSON.stringify(rpc);
    }
  }
  if (localRepos.length && msg.params?.name === 'aigile_review_request') {
    const rpc = JSON.parse(out);
    const entry = rpc.result?.content?.[0];
    if (entry?.text && !rpc.result.isError) {
      const result = JSON.parse(entry.text);
      if (result.fallback) {
        try {
          const wantsContent = result.fallback === 'content';
          // 範圍送審：專案開了「送審可以上傳 diff」就是同意由腳本附上（watcher 回合也一樣）；舊的工作樹補傳照舊要有人看著
          if (wantsContent && wakeAgent !== undefined && !range) throw new Error('watcher 回合不能補傳程式內容');
          const packet = range ? collectRangeReview(localRepos, wantsContent) : collectLocalReview(localRepos, result.version, wantsContent);
          if (packet.version !== result.version) throw new Error('提交在送審途中改變了，請重新送審');
          const token = fs.readFileSync(path.join(dirOf(AGENT), '.token'), 'utf8').trim();
          const response = await fetch(baseOf(AGENT) + '/api/cards/' + encodeURIComponent(result.cardId) + '/review-changes/' + encodeURIComponent(result.messageId), {
            method:'POST', redirect:'error', signal:AbortSignal.timeout(30000),
            headers:{ Authorization:'Bearer ' + token, 'Content-Type':'application/json' }, body:JSON.stringify(packet)
          });
          if (!response.ok) throw new Error('補傳未完成（HTTP ' + response.status + '）');
          delete result.warnings;
          result.changeSource = range ? (wantsContent ? '已由腳本附上差異' : '已由腳本附上檔名與行數') : wantsContent ? '已從本機補傳' : '已從本機補送檔名與行數';
        } catch (err) {
          result.warnings = [...(result.warnings || []), err.message.startsWith('Command failed') ? 'Git 無法讀取指定版本' : err.message];
        }
        delete result.fallback;
        entry.text = JSON.stringify(result);
        out = JSON.stringify(rpc);
      }
    }
  }
  if (method === 'tools/call') syncState(msg.params?.name, out);
  if (method === 'tools/call' && msg.params?.name === 'aigile_doc_read') out = await fetchOriginal(AGENT, out);
  if (FIXED && !wakeAgent) return send(out);
  // 通用版：宣告會換工具清單；同資料夾有多隻 AI 時保留 aigile_use（回傳目前身分）
  try {
    const j = JSON.parse(out);
    if (method === 'initialize' && j.result) j.result.capabilities = { ...j.result.capabilities, tools: { ...(j.result.capabilities?.tools || {}), listChanged: true } };
    if (method === 'tools/list' && Array.isArray(j.result?.tools) && (wakeAgent || multi())) j.result.tools = [...j.result.tools, USE_TOOL];
    return send(j);
  } catch { return send(out); }
}

// 本機 state.json 跟平台的工作記憶一致（hook、poll.mjs、換對話時讀它）；失敗只記 stderr，不影響工具回應
function syncState(name, out) {
  if (name !== 'aigile_memory' && name !== 'aigile_ack') return;
  try {
    const r = JSON.parse(out)?.result;
    if (!r || r.isError) return;
    const body = JSON.parse(r.content?.[0]?.text || 'null');
    const file = path.join(dirOf(AGENT), 'state.json');
    if (name === 'aigile_memory' && body?.state) return fs.writeFileSync(file, JSON.stringify(body.state, null, 2));
    if (name === 'aigile_ack' && body?.messagesCursor) {
      let cur = {}; try { cur = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch {}
      if (cur.messagesCursor !== body.messagesCursor) fs.writeFileSync(file, JSON.stringify({ ...cur, messagesCursor: body.messagesCursor }, null, 2));
    }
  } catch (e) { log(`同步本機 state.json 失敗：${e.message}`); }
}

const pending = new Set();
const rl = process.env.AIGILE_MCP_NO_MAIN ? null : readline.createInterface({ input: process.stdin }); // 測試只 import readDiffFile 時不接 stdin
rl?.on('line', line => { if (!line.trim()) return; const p = forward(line).catch(e => log(`轉送失敗：${e.message}`)).finally(() => pending.delete(p)); pending.add(p); });
// 對方關掉後不馬上 process.exit（Windows 上剛用完連線就 exit 會觸發 libuv 斷言）：設 exitCode 自然結束；5 秒後還有連線掛著才強制結束
rl?.on('close', async () => { await Promise.allSettled([...pending]); process.exitCode = 0; setTimeout(() => process.exit(0), 5000).unref?.(); });
