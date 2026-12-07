// 使用隔離家目錄和假站台：接入檢查立即失敗時，啟動器下一輪仍能回報視窗已關。
import './test-home.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { pollOnce } from '../packages/aigile-launcher/src/launcher-core.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigile-early-exit-'));
const home = path.join(tmp, 'home'), workspace = path.join(tmp, 'workspace'), scripts = path.join(tmp, 'scripts');
for (const dir of [home, workspace, scripts]) fs.mkdirSync(dir);
fs.copyFileSync(fileURLToPath(new URL('../public/aigile-start.mjs', import.meta.url)), path.join(scripts, 'aigile-start.mjs'));
fs.writeFileSync(path.join(scripts, 'aigile-setup.mjs'), 'process.exit(1);\n');
const server = http.createServer((req, res) => {
  if (req.url.endsWith('/setup')) return res.end('（初次接入）\n下一行整行就是 Token\nfixture_token_1234567890\n--agent PG_TEST\n');
  if (req.url === '/api/me/watcher-env') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ agent: 'PG_TEST' })); }
  res.writeHead(404); res.end();
}).listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}`;
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ base, token: 'lk_fixture_only' }));
try {
  const child = spawn(process.execPath, [path.join(scripts, 'aigile-start.mjs'), '--agent', 'PG_TEST', '--base', base, '--tool', 'codex', '--launcher-job', 'ljob_fixture'], {
    cwd: workspace, env: { ...process.env, AIGILE_LAUNCHER_HOME: home }, stdio: 'pipe',
  });
  let out = ''; child.stdout.on('data', chunk => { out += chunk; });
  const [code] = await once(child, 'close');
  assert.equal(code, 1); assert.match(out, /接入檢查/);
  const marker = path.join(home, 'windows', 'ljob_fixture');
  assert.equal(Number(fs.readFileSync(marker, 'utf8')), child.pid);
  let closed = false;
  const fakeFetch = async url => {
    if (url.endsWith('/closed')) { closed = true; return { ok: true }; }
    return { ok: true, json: async () => ({ jobs: [], removals: [] }) };
  };
  await pollOnce({ home, fetchFn: fakeFetch });
  assert.equal(closed, true); assert.equal(fs.existsSync(marker), false);
  console.log('launcher-early-exit-test: passed');
} finally {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
