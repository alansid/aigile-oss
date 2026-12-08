// Uses a fake server and synthetic pairing code; no agent token files are read.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { main } from '../packages/aigile-launcher/src/launcher-core.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aigile-otp-stdin-'));
const previous = process.cwd();
try {
  process.chdir(root);
  const env = {
    ...process.env,
    AIGILE_LAUNCHER_HOME: path.join(root, 'launcher'),
    AIGILE_LAUNCHER_AUTOSTART_DIR: path.join(root, 'autostart'),
    AIGILE_LAUNCHER_NO_LAUNCHCTL: '1',
    AIGILE_LAUNCHER_MACHINE_ID: 'fixture',
  };
  const code = 'ABCD2345';
  let received = false;
  const fetchFn = async (url, opts) => {
    if (url.endsWith('/api/health')) return Response.json({ launcherVersions: { min: '1.0.0', max: '9.0.0' } });
    assert.ok(url.endsWith('/api/launcher/pair'));
    received = JSON.parse(opts.body).otp === code;
    return Response.json({ launcherId: 'fixture', token: 'fixture-only', name: 'test', generation: 'gen_fixture' });
  };
  const argv = ['https://example.test', '--otp-stdin', '--no-daemon'];
  assert.ok(argv.every(a => !a.includes(code)));
  assert.equal(await main(argv, { env, fetchFn, stdin: Readable.from([code.toLowerCase() + '\n']) }), 0);
  assert.equal(received, true);
  await assert.rejects(
    main(argv, { env, fetchFn, stdin: Readable.from(['\n']) }),
    /一次性碼格式不對/,
  );
  const oldWarn = console.warn;
  const warnings = [];
  console.warn = message => warnings.push(String(message));
  try {
    const oldEnv = { ...env, AIGILE_LAUNCHER_HOME: path.join(root, 'legacy') };
    assert.equal(await main(['https://example.test', '--otp', code, '--no-daemon'], { env: oldEnv, fetchFn }), 0);
  } finally {
    console.warn = oldWarn;
  }
  assert.ok(warnings.some(w => w.includes('--otp') && w.includes('警告')));
  assert.ok(warnings.every(w => !w.includes(code)));
  const moduleUrl = pathToFileURL(path.join(previous, 'packages/aigile-launcher/src/launcher-core.js')).href;
  const runner = path.join(root, 'runner.mjs');
  fs.writeFileSync(runner, `import { main } from ${JSON.stringify(moduleUrl)};
    const fetchFn = async (url, opts) => url.endsWith('/api/health')
      ? Response.json({ launcherVersions: { min:'1.0.0', max:'9.0.0' } })
      : Response.json({ launcherId:'fixture', token:'fixture-only', name:'test', generation:'gen_fixture' });
    if (process.argv.some(a => a.includes('ABCD2345'))) process.exit(9);
    await main(['https://example.test', '--otp-stdin', '--no-daemon'], { fetchFn });`);
  const outcome = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [runner], { cwd: root, env: { ...env, AIGILE_LAUNCHER_HOME: path.join(root, 'child') }, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', x => { out += x; });
    child.stderr.on('data', x => { out += x; });
    child.on('error', reject);
    child.on('close', value => resolve({ code: value, out }));
    child.stdin.end(code + '\n');
  });
  assert.equal(outcome.code, 0, outcome.out);
  assert.ok(!outcome.out.includes(code));
  console.log('launcher-stdin-secret-test: passed');
} finally {
  process.chdir(previous);
  fs.rmSync(root, { recursive: true, force: true });
}
