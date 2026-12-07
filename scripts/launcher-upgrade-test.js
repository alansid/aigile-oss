import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { newerVersion, requestUpgrade } from '../packages/aigile-launcher/src/upgrade.js';
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aigile-upgrade-test-'));
try {
  assert.equal(newerVersion('1.4.4', '1.4.3'), true);
  assert.equal(newerVersion('1.4.3', '1.4.4'), false);
  assert.equal(newerVersion('1.4.4;bad', '1.4.3'), false);
  let got;
  const launch = (version, receivedHome) => {
    got = { version, receivedHome };
    const child = new EventEmitter(); child.unref = () => {}; child.kill = () => {};
    setTimeout(() => fs.writeFileSync(path.join(home, 'daemon-instance.json'), JSON.stringify({ nonce: 'new', version })), 10);
    return child;
  };
  fs.writeFileSync(path.join(home, 'daemon-instance.json'), JSON.stringify({ nonce: 'old', version: '1.4.3' }));
  assert.deepEqual(await requestUpgrade({ version: '1.4.4', current: '1.4.3', home, nonce: 'old', launch, timeoutMs: 500, pollMs: 5 }), { attempted: true, takenOver: true });
  assert.deepEqual(got, { version: '1.4.4', receivedHome: home });
  const failed = () => { const child = new EventEmitter(); child.kill = () => {}; setTimeout(() => child.emit('exit', 1), 5); return child; };
  assert.deepEqual(await requestUpgrade({ version: '1.4.5', current: '1.4.4', home, nonce: 'new', launch: failed, timeoutMs: 100, pollMs: 5 }), { attempted: true, error: 'npm_failed' });
  console.log('isolated launcher upgrade tests passed');
} finally { fs.rmSync(home, { recursive: true, force: true }); }
