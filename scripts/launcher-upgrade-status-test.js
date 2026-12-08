import assert from 'node:assert/strict';
import { startKit } from './browser-kit.js';
const kit = await startKit('launcher-upgrade-status');
try {
  const call = async (token, route, method, body) => {
    const r = await kit.call(token, route, method, body);
    assert.ok(r.status < 300, `${route}: ${r.status}`); return r.body;
  };
  const owner = await call(null, '/api/join', 'POST', { name:'Owner', role:'PO' });
  const { otp } = await call(owner.token, '/api/launcher/otp', 'POST');
  const device = await call(null, '/api/launcher/pair', 'POST', { otp, name:'Test PC', platform:'win32', workspace:'D:/isolated' });
  await call(device.token, '/api/launcher/upgrade-status', 'POST', { current:'1.4.3', required:'1.4.4', error:'npm_failed' });
  let state = await call(owner.token, '/api/launcher');
  assert.equal(state.launchers.find(x => x.id === device.launcherId).upgradeFailure.error, 'npm_failed');
  assert.equal((await kit.call(device.token, '/api/launcher/upgrade-status', 'POST', { current:'1.4.3', required:'1.4.4;bad', error:'npm_failed' })).status, 400);
  assert.equal((await kit.call(null, '/api/launcher/upgrade-status', 'POST', { current:'1.4.3', required:'1.4.4', error:'npm_failed' })).status, 401);
  await call(device.token, '/api/launcher/upgrade-status', 'POST', { current:'1.4.4', required:'1.4.4', error:'ok' });
  state = await call(owner.token, '/api/launcher');
  assert.equal(state.launchers.find(x => x.id === device.launcherId).upgradeFailure, null);
  assert.equal(state.launchers.find(x => x.id === device.launcherId).launcherVersion, '1.4.4');
  const pollRes = await fetch(kit.BASE + '/api/launcher/poll', {
    headers: { Authorization: 'Bearer ' + device.token, 'X-Aigile-Launcher-Version': '1.4.6' },
  });
  assert.equal(pollRes.status, 200);
  state = await call(owner.token, '/api/launcher');
  assert.equal(state.launchers.find(x => x.id === device.launcherId).launcherVersion, '1.4.6');
  console.log('launcher upgrade status tests passed');
} finally { await kit.stop(); }


