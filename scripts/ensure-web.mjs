// npm start 之前自動把 React 網頁建好：沒有 dist/、或原始碼比 dist/ 新才建，建不起來就警告後照樣啟動（會送舊版畫面）。
// 不建置：設 AIGILE_SKIP_BUILD=1，或指定了 AIGILE_WEB_DIR。Docker 的 CMD 直接跑 node server.js，不經過這裡。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist', 'index.html');

function newest(dir) {
  let t = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    t = Math.max(t, e.isDirectory() ? newest(p) : fs.statSync(p).mtimeMs);
  }
  return t;
}

function stale() {
  if (!fs.existsSync(out)) return '還沒有建好的網頁（dist/）';
  const built = fs.statSync(out).mtimeMs;
  for (const dir of ['web/src', 'public']) {
    const d = path.join(root, dir);
    if (fs.existsSync(d) && newest(d) > built) return `${dir}/ 有比 dist/ 更新的檔案`;
  }
  return '';
}

function run(args) {
  const r = spawnSync(['npm', ...args].join(' '), { cwd: root, stdio: 'inherit', shell: true });
  return r.status === 0;
}

if (process.env.AIGILE_SKIP_BUILD || process.env.AIGILE_WEB_DIR || !fs.existsSync(path.join(root, 'web'))) process.exit(0);
const why = stale();
if (!why) process.exit(0);
console.log(`${why}，先建置 React 網頁（只有第一次或程式更新後會花約一分鐘；不想建置請設 AIGILE_SKIP_BUILD=1）`);
if (!fs.existsSync(path.join(root, 'node_modules', 'vite')) && !run(['ci', '--no-audit', '--no-fund'])) {
  console.warn('npm ci 失敗，略過建置；會先送舊版畫面。請檢查網路後再執行 npm start');
  process.exit(0);
}
if (!run(['run', 'web:build'])) console.warn('建置失敗，會先送舊版畫面。請看上面的錯誤訊息');
