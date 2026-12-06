// npm test：三種測試都跑——舊的全套（scripts/run-all.js）、React 的單元測試（Node Test Runner）、
// 畫面測試（Playwright，舊版與 React 版各一輪）。其中一種沒過，後面照跑，最後一起列出。
//   npm test                 三種全部
//   npm test -- c341 s4      只跑舊全套裡檔名含這些字的（--no-retry 也照舊傳給它）
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);
// 直接用 node 執行套件的程式，不經 shell（Windows 的 npm、npx 是 .cmd）
const bin = (name, file) => path.join(path.dirname(require.resolve(`${name}/package.json`)), file);
const run = (label, args, env = {}) => {
  console.log(`\n=== ${label} ===`);
  return spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } }).status === 0;
};

const args = process.argv.slice(2);
const failed = [];
const step = (label, argv, env) => { const ok = run(label, argv, env); if (!ok) failed.push(label); return ok; };

step('舊全套', ['scripts/run-all.js', ...args]);
if (!args.some(a => !a.startsWith('-'))) {
  step('單元測試', ['--experimental-strip-types', '--test', 'web/src/**/*.test.ts']);
  const built = step('建置 React 版', [bin('vite', 'bin/vite.js'), 'build', '--config', 'web/vite.config.ts']);
  const playwright = [bin('@playwright/test', 'cli.js'), 'test', '-c', 'web/playwright.config.ts'];
  step('畫面測試（舊版）', playwright, { WEB: '' });
  if (built) step('畫面測試（React 版）', playwright, { WEB: 'react' });
}
if (failed.length) console.log(`\n沒過：${failed.join('、')}`);
process.exitCode = failed.length ? 1 : 0;
