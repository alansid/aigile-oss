#!/usr/bin/env node
// 送審並附上差異：用 git 從「已提交的版本」算好改了哪些檔、增刪行數和逐行差異，送審時直接附上。
// 什麼 git 主機都通（GitHub、GitLab、Azure DevOps…），伺服器不連你的 git、不存讀取金鑰；比較只認這支腳本算的，不要自己寫 diff。
// 專案要開「送審可以上傳 diff」才附內容；沒開時只附檔名與行數（專案開了本機補傳）或不附。二進位檔只列檔名；每檔 500 行、總共 2 MB 為上限。
//
// 用法（在工作資料夾執行，工作樹要在這個資料夾底下）：
//   node .aigile/watcher/aigile-review.mjs --agent PG_XXXX --card MAIN-12 --repo <工作樹>=[<基底>..]<40 碼 SHA> --note "改了什麼、怎麼驗證"
//   兩版一起送：再加一個 --repo（依平台、開源順序）
//   選填：--test "測試名稱=pass"（或 =fail，可多個）、--reviewer p_xxx、--model claude-opus-5-5、--branch 分支名
//   --dry-run：只在本機算，印出版本與檔案清單，不送出
//   --upload-only：只上傳比較、不送審：不挑審查者、不發訊息、不叫醒任何人，也不算送審或通過；--note 選填。
//     流程沒有審查步驟時用這個，卡上看得到這版比較，流程「比較已上傳」收到對應 SHA 就打勾
// 需要 AIGILE_BASE（沒設就讀 .aigile/<代號>/watcher.env）與 Token（AIGILE_TOKEN、AIGILE_TOKEN_FILE 或 .aigile/<代號>/.token）。
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const all = name => {
  const out = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === `--${name}`) out.push(argv[++i] ?? '');
    else if (argv[i].startsWith(`--${name}=`)) out.push(argv[i].slice(name.length + 3));
  }
  return out;
};
const one = name => all(name).at(-1) ?? '';
const die = msg => { console.error('aigile-review：' + msg); process.exit(1); };

// 不認得的參數一律停下：舊版腳本看不懂新參數（例如 --upload-only）時，不能當成沒寫就真的送審
const VALUES = new Set(['agent', 'card', 'note', 'repo', 'test', 'reviewer', 'model', 'branch']), FLAGS = new Set(['dry-run', 'upload-only']);
for (let i = 0; i < argv.length; i++) {
  const [, name, eq] = /^--([a-z-]+)(=)?/.exec(argv[i]) || [];
  if (VALUES.has(name)) { if (!eq && ++i >= argv.length) die('--' + name + ' 後面要有值'); continue; }
  if (!FLAGS.has(name) || argv[i] !== '--' + name) die('不認得的參數 ' + argv[i].slice(0, 60) + '；沒有送出任何東西。可用：' + [...VALUES, ...FLAGS].map(x => '--' + x).join('、'));
}

const AGENT = one('agent');
if (!/^[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)?$/.test(AGENT)) die('請帶 --agent 你的代號，例如 --agent PG_XXXX');
const card = one('card');
if (!/^[A-Za-z][\w-]{1,19}$/.test(card)) die('請帶 --card 卡號，例如 --card MAIN-12');
const note = one('note').trim();
const dry = argv.includes('--dry-run'), uploadOnly = argv.includes('--upload-only');
if (!note && !dry && !uploadOnly) die('請帶 --note（改了什麼、怎麼驗證）');
if (uploadOnly && ['reviewer', 'test'].some(k => all(k).length)) die('--upload-only 不送審，不能帶 --reviewer、--test');
const repos = all('repo').map(spec => {
  const m = /^(.+)=(?:([^=]+?)\.\.)?([a-f0-9]{40})$/.exec(spec);
  if (!m) die('--repo 格式是 <工作樹>=[<基底>..]<40 碼 SHA>，例如 --repo plat=main..' + 'a'.repeat(40));
  return { worktree: path.resolve(m[1]), sha: m[3], ...(m[2] ? { base: m[2] } : {}) }; // 工作樹照目前資料夾解析
});
if (repos.length < 1 || repos.length > 2) die('要 1～2 個 --repo（依平台、開源順序）');
const tests = all('test').map(t => {
  const m = /^(.+)=(pass|fail)$/.exec(t);
  if (!m) die('--test 格式是 "測試名稱=pass" 或 "測試名稱=fail"');
  return { name: m[1].trim(), passed: m[2] === 'pass' };
});

// 共用 MCP 轉接腳本算差異的那一段（同一個資料夾）；不啟動轉接、不接 stdin。
// 載入時先藏起這支的參數：轉接腳本看到 --agent 會當成舊用法去找旁邊的 watcher.env，找不到就結束
process.env.AIGILE_MCP_NO_MAIN = '1';
delete process.env.AIGILE_WAKE_AGENT;
const savedArgv = process.argv;
process.argv = savedArgv.slice(0, 2);
const { prepareReview, collectRangeReview } = await import(new URL('./aigile-mcp.mjs', import.meta.url).href).catch(e => die('找不到同資料夾的 aigile-mcp.mjs（' + e.message + '）；請重新跑接入檢查下載腳本'));
process.argv = savedArgv;

let prepared, version;
try {
  prepared = prepareReview({ repos });
  version = collectRangeReview(prepared.repos, false).version;
} catch (e) { die(e.message); }

if (dry) {
  const packet = collectRangeReview(prepared.repos, false);
  console.log(JSON.stringify({ version, repositories: packet.repositories.map(r => ({ origin: r.origin, base: r.base, sha: r.sha })), files: packet.files.map(f => ({ origin: f.origin, name: f.name, status: f.status, added: f.added, removed: f.removed, ...(f.binary ? { binary: true } : {}) })) }, null, 2));
  process.exit(0);
}

const dir = path.join(process.cwd(), '.aigile', AGENT);
let envBase = '';
try { envBase = /^AIGILE_BASE=(.*)$/m.exec(fs.readFileSync(path.join(dir, 'watcher.env'), 'utf8'))?.[1].trim() || ''; } catch {}
const BASE = (process.env.AIGILE_BASE || envBase).replace(/\/+$/, '');
if (!/^https?:\/\//.test(BASE)) die('找不到平台網址：設 AIGILE_BASE，或在工作資料夾執行（讀 .aigile/' + AGENT + '/watcher.env）');
let token = process.env.AIGILE_TOKEN || '';
if (!token) { try { token = fs.readFileSync(process.env.AIGILE_TOKEN_FILE || path.join(dir, '.token'), 'utf8').trim(); } catch {} }
if (!token) die('找不到 Token（.aigile/' + AGENT + '/.token）');

const call = async (p, body) => {
  const r = await fetch(BASE + p, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000), headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error?.message || 'HTTP ' + r.status);
  return j;
};

// 只上傳：先問專案能附什麼（逐行或只有檔名與行數），照這個算好再送；兩段之間提交變了就不送。
// 連過網路後不呼叫 process.exit（Windows 上 fetch 的連線還在收尾時結束程序會崩潰），失敗用 exitCode
async function uploadOnlyMain() {
  const path_ = `/api/cards/${encodeURIComponent(card)}/change-upload`, head = { version, origins: prepared.args.origins, ...(note ? { note } : {}) };
  let out;
  try {
    const pre = await call(path_, head);
    const packet = collectRangeReview(prepared.repos, pre.mode === 'content');
    if (packet.version !== version) throw new Error('提交在上傳途中改變了，請重跑');
    const res = await call(path_, { ...head, ...packet });
    out = { cardId: res.cardId, version: res.version, uploaded: res.mode === 'content' ? '已附上差異（只上傳、沒有送審）' : '已附上檔名與行數（只上傳、沒有送審）', files: res.files, added: res.added, removed: res.removed, ...(res.warnings ? { warnings: res.warnings } : {}) };
  } catch (e) { console.error('aigile-review：上傳比較失敗：' + e.message); process.exitCode = 1; return; }
  console.log(JSON.stringify(out, null, 2));
}

if (uploadOnly) await uploadOnlyMain();
else {
const reviewerId = one('reviewer'), model = one('model'), branch = one('branch');
let res;
try {
  res = await call(`/api/cards/${encodeURIComponent(card)}/review-request`, { ...prepared.args, version, note, tests,
    ...(reviewerId ? { reviewerId } : {}), ...(model ? { model } : {}), ...(branch ? { branch } : {}) });
} catch (e) { die('送審失敗：' + e.message); }
const out = { cardId: res.cardId, version: res.version, messageId: res.messageId, reviewers: (res.reviewers || []).map(p => p.name) };
if (res.fallback) {
  try {
    const packet = collectRangeReview(prepared.repos, res.fallback === 'content');
    if (packet.version !== res.version) throw new Error('提交在送審途中改變了，請重新送審');
    await call(`/api/cards/${encodeURIComponent(res.cardId)}/review-changes/${encodeURIComponent(res.messageId)}`, packet);
    out.changeSource = res.fallback === 'content' ? '已由腳本附上差異' : '已由腳本附上檔名與行數';
    out.files = packet.files.length;
    if (packet.byteLimit) out.warnings = ['差異超過 2 MB，部分檔案只附檔名與行數'];
  } catch (e) { out.warnings = ['送審成功，但附差異失敗：' + e.message]; }
} else if (res.warnings) out.warnings = res.warnings;
console.log(JSON.stringify(out, null, 2));
}
