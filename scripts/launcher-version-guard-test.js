import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigile-version-guard-'));
const git = (...args) => execFileSync('git', ['-C', tmp, '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'core.autocrlf=false', ...args], { stdio: 'pipe', encoding: 'utf8' }).trim();
const put = (name, value) => { const f = path.join(tmp, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, value); };
try {
  git('init', '-q');
  put('packages/aigile-launcher/scripts/pack-runtime.mjs', 'const files = ["watcher.mjs"];\n');
  put('packages/aigile-launcher/package.json', '{"version":"1.4.2"}');
  put('public/watcher.mjs', '// original\n');
  git('add', '.'); git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  const event = path.join(tmp, 'event.json');
  fs.writeFileSync(event, JSON.stringify({ before: base }));
  const guard = fileURLToPath(new URL('./launcher-version-guard.mjs', import.meta.url));
  const run = () => spawnSync(process.execPath, [guard], { cwd: tmp, encoding: 'utf8', env: { ...process.env, GITHUB_EVENT_PATH: event } });
  assert.equal(run().status, 0);
  put('public/watcher.mjs', '// changed\n'); git('add', '.'); git('commit', '-qm', 'changed');
  const bad = run(); assert.notEqual(bad.status, 0); assert.match(bad.stderr, /not increased/);
  put('packages/aigile-launcher/package.json', '{"version":"1.4.3"}'); git('add', '.'); git('commit', '-qm', 'bump');
  const good = run(); assert.equal(good.status, 0, good.stderr);
  console.log('launcher-version-guard-test: passed');
} finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
