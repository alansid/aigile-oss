// macOS 開終端機：真的跑 AppleScript 組指令（不開視窗），並確認 osascript 失敗會往外丟
import './test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DARWIN_SCRIPT, defaultSpawnTerminal } from '../packages/aigile-launcher/src/launcher-core.js';

if (process.platform !== 'darwin') {
  console.log('非 macOS，不適用');
  process.exit(0);
}

const open = 'tell application "Terminal" to do script shellLine';
assert.ok(DARWIN_SCRIPT.includes(open));
const line = execFileSync('osascript', ['-e', DARWIN_SCRIPT.replace(open, 'return shellLine'), '--', '/tmp/work dir', 'AIGILE_AGENT=PG_TEST', 'AIGILE_LAUNCHER_HOME=/tmp/home', '/usr/bin/node', 'start.mjs', '--tool', 'claude'], { encoding: 'utf8' });
assert.equal(line.trim(), "cd '/tmp/work dir' && env 'AIGILE_AGENT=PG_TEST' 'AIGILE_LAUNCHER_HOME=/tmp/home' '/usr/bin/node' 'start.mjs' '--tool' 'claude'; [ $? -eq 75 ] && exit");

// 用假的 osascript 驗成功與失敗，不開真的視窗
const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'aigile-osa-'));
const oldPath = process.env.PATH;
const spec = { cwd: bin, agent: 'PG_TEST', cmd: process.execPath, args: ['x'], env: {} };
const fake = code => fs.writeFileSync(path.join(bin, 'osascript'), `#!/bin/sh\nexit ${code}\n`, { mode: 0o755 });
try {
  process.env.PATH = bin;
  fake(1);
  await assert.rejects(async () => defaultSpawnTerminal(spec));
  fake(0);
  await defaultSpawnTerminal(spec);
} finally {
  process.env.PATH = oldPath;
  fs.rmSync(bin, { recursive: true, force: true });
}
console.log('macOS 開終端機測試通過');
