// CI compares the actual change against the PR base or preceding push, without a registry dependency.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

if (!process.env.GITHUB_EVENT_PATH) {
  console.log('CLI version guard: no GitHub event; comparison runs in CI');
  process.exit(0);
}
const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
let base = event.pull_request?.base?.sha || event.before;
if (!base || /^0+$/.test(base)) {
  base = execFileSync('git', ['rev-parse', 'origin/' + event.repository.default_branch], { encoding: 'utf8' }).trim();
}
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
const packFiles = rev => {
  const content = rev ? git('show', `${rev}:packages/aigile-launcher/scripts/pack-runtime.mjs`) : fs.readFileSync('packages/aigile-launcher/scripts/pack-runtime.mjs', 'utf8');
  const list = /const files = \[([\s\S]*?)\];/.exec(content);
  if (!list) throw new Error('Cannot find CLI runtime file list');
  return [...list[1].matchAll(/["']([^"']+\.mjs)["']/g)].map(m => `public/${m[1]}`);
};
const paths = new Set([...packFiles(base), ...packFiles()]);
const changed = git('diff', '--name-only', base, 'HEAD', '--', 'packages/aigile-launcher', 'public').trim().split('\n').filter(Boolean);
const affectsPackage = changed.some(p => paths.has(p) || /^packages\/aigile-launcher\/(?:bin|src|scripts)\//.test(p) || p === 'packages/aigile-launcher/package.json');
if (affectsPackage) {
  const before = JSON.parse(git('show', `${base}:packages/aigile-launcher/package.json`)).version;
  const after = JSON.parse(fs.readFileSync('packages/aigile-launcher/package.json', 'utf8')).version;
  const parts = v => { if (!/^\d+\.\d+\.\d+$/.test(v)) throw new Error(`Invalid CLI version: ${v}`); return v.split('.').map(Number); };
  const a = parts(after), b = parts(before);
  const greater = a[0] > b[0] || (a[0] === b[0] && (a[1] > b[1] || (a[1] === b[1] && a[2] > b[2])));
  if (!greater) throw new Error(`CLI content changed but its version was not increased (${before} -> ${after})`);
}
console.log('CLI version guard: passed');
