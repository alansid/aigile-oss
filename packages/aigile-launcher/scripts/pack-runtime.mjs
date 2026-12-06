// 把接入腳本放進 npm 包的 runtime/<版>/，每一版附 edition.json（來源 commit、每支雜湊、給哪個站台用）
// 獨立開源包讀這個程式庫的 origin/main；雙版包指定兩個程式庫，兩邊都讀已進 origin/main 的提交：
//   AIGILE_PACK_SITE=<站台程式庫> AIGILE_PACK_SITE_BASE=https://站台網址 AIGILE_PACK_OSS=<開源程式庫> npm pack
// 本機測試用 --dev：只放這個程式庫工作區的腳本，不能拿去發布
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const output = fileURLToPath(new URL('../runtime/', import.meta.url));
const files = [
  "aigile-start.mjs",
  "aigile-setup.mjs",
  "watcher.mjs",
  "aigile-wait.mjs",
  "aigile-codex.mjs",
  "aigile-codex-ui.mjs",
  "aigile-antigravity.mjs",
  "aigile-hook.mjs",
  "aigile-opencode.mjs",
  "aigile-mcp.mjs",
  "poll.mjs",
  "aigile-review.mjs",
  "aigile-project-rules.mjs",
  "aigile-doctor.mjs"
];
const stop = message => { console.error('打包停止：' + message); process.exit(1); };
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });

// 從程式庫目前的 commit 讀腳本；commit 不在 origin/main、或腳本有沒提交的修改就停
function fromRepo(dir) {
  let commit = '';
  try { commit = git(dir, 'rev-parse', 'HEAD').toString().trim(); } catch { stop(dir + ' 不是 git 程式庫'); }
  try { git(dir, 'fetch', '--quiet', 'origin', 'main'); git(dir, 'merge-base', '--is-ancestor', commit, 'FETCH_HEAD'); }
  catch { stop(dir + ' 的 ' + commit + ' 不在 origin/main（或抓不到 origin）'); }
  const publicFiles = files.map(name => 'public/' + name);
  if (git(dir, 'status', '--porcelain', '--', ...publicFiles).toString().trim()) stop(dir + ' 的接入腳本有沒提交的修改');
  if (git(dir, 'diff', '--name-only', commit, 'FETCH_HEAD', '--', ...publicFiles).toString().trim()) stop(dir + ' 的接入腳本與目前 origin/main 不同，請用已進 main 的新版');
  return { commit, read: name => git(dir, 'show', commit + ':public/' + name) };
}

function write(edition, base, source) {
  const dir = path.join(output, edition);
  mkdirSync(dir, { recursive: true });
  const hashes = {};
  for (const name of files) {
    const content = source.read(name);
    writeFileSync(path.join(dir, name), content);
    hashes[name] = createHash('sha256').update(content).digest('hex');
  }
  writeFileSync(path.join(dir, 'edition.json'), JSON.stringify({ edition, base, commit: source.commit, files: hashes }, null, 2) + '\n');
  console.log(`runtime/${edition}：${source.commit || '本機工作區（不能發布）'}${base ? '，只給 ' + base : ''}`);
}

rmSync(output, { recursive: true, force: true });
if (process.argv.includes('--dev')) {
  write('oss', '', { commit: '', read: name => readFileSync(path.join(root, 'public', name)) });
} else {
  const { AIGILE_PACK_SITE: site, AIGILE_PACK_SITE_BASE: base, AIGILE_PACK_OSS: oss } = process.env;
  if (!site && !base && !oss) write('oss', '', fromRepo(root));
  else {
    if (!site || !base || !oss) stop('雙版要給 AIGILE_PACK_SITE、AIGILE_PACK_SITE_BASE、AIGILE_PACK_OSS（本機測試用 --dev）');
    if (!/^https:\/\/[^/]+$/.test(base)) stop('AIGILE_PACK_SITE_BASE 要是 https 網址、後面不帶斜線');
    const sources = [fromRepo(site), fromRepo(oss)];
    if (sources[0].commit === sources[1].commit) stop('兩個程式庫是同一個 commit，請確認有沒有填錯');
    write('site', base, sources[0]);
    write('oss', '', sources[1]);
  }
}
