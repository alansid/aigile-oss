// Local offline fixture: checks that npx does not consume the piped pairing code.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aigile-npx-stdin-'));
try {
  const pkg = path.join(root, 'package');
  fs.mkdirSync(pkg);
  fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({
    name: 'aigile-stdin-fixture', version: '0.0.1', bin: { 'aigile-stdin-fixture': 'cli.js' },
  }));
  fs.writeFileSync(path.join(pkg, 'cli.js'), `#!/usr/bin/env node
const fs = require('node:fs');
const code = fs.readFileSync(0, 'utf8').trim();
if (code !== 'ABCD2345' || process.argv.some(a => a.includes(code))) process.exit(2);
console.log('stdin received');\n`);
  const result = await new Promise((resolve, reject) => {
    const win = process.platform === 'win32';
    const args = ['--yes', '--offline', '--package', './package', 'aigile-stdin-fixture'];
    const child = spawn(win ? process.env.ComSpec : 'npx', win ? ['/d', '/c', 'npx.cmd', ...args] : args,
      { cwd: root, env: { ...process.env, npm_config_cache: path.join(root, 'cache') }, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', x => { out += x; });
    child.stderr.on('data', x => { out += x; });
    child.on('error', reject);
    child.on('close', code => resolve({ code, out }));
    child.stdin.end('ABCD2345\n');
  });
  assert.equal(result.code, 0, result.out);
  assert.match(result.out, /stdin received/);
  assert.ok(!result.out.includes('ABCD2345'));
  console.log('npx-stdin-secret-test: passed');
} finally {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
