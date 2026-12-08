import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
export function newerVersion(required, current) {
  if (typeof required !== 'string' || typeof current !== 'string' || !VERSION.test(required) || !VERSION.test(current)) return false;
  const a = required.split('.').map(Number), b = current.split('.').map(Number);
  if (![...a, ...b].every(Number.isSafeInteger)) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

// A fixed numeric release is the only server input allowed into the command.
export function spawnUpgrade(version, home, env = process.env) {
  if (!VERSION.test(version)) throw new Error('invalid_version');
  const args = ['-y', `aigile-cli@${version}`, 'run'];
  const child = process.platform === 'win32'
    ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `npx -y aigile-cli@${version} run`], { env: { ...env, AIGILE_LAUNCHER_HOME: home, AIGILE_LAUNCHER_UPGRADE: '1' }, detached: true, windowsHide: true, stdio: 'ignore' })
    : spawn('npx', args, { env: { ...env, AIGILE_LAUNCHER_HOME: home, AIGILE_LAUNCHER_UPGRADE: '1' }, detached: true, stdio: 'ignore' });
  return child;
}

export async function requestUpgrade({ version, current, home, nonce, env = process.env, launch = spawnUpgrade, timeoutMs = 120000, pollMs = 250 }) {
  if (!newerVersion(version, current)) return { attempted: false };
  let child, failure = null;
  try {
    child = launch(version, home, env);
    child.once('error', () => { failure = 'spawn_failed'; });
    child.once('exit', code => { if (code !== 0) failure = 'npm_failed'; });
  } catch { return { attempted: true, error: 'spawn_failed' }; }
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    let instance;
    try { instance = JSON.parse(fs.readFileSync(path.join(home, 'daemon-instance.json'), 'utf8')); } catch {}
    if (instance?.nonce && instance.nonce !== nonce && instance.version === version) {
      child.unref?.();
      return { attempted: true, takenOver: true };
    }
    if (failure) return { attempted: true, error: failure };
    await new Promise(resolve => setTimeout(resolve, pollMs));
  }
  try { child.kill(); } catch {}
  return { attempted: true, error: 'takeover_timeout' };
}
