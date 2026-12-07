import { defineConfig } from '@playwright/test';

// 本機不重試（不用重試蓋掉時序問題）；用系統裝的 Chrome，不下載瀏覽器
export default defineConfig({
  testDir: './e2e',
  retries: 0,
  timeout: process.env.AIGILE_TEST_PG_URL ? 90_000 : 30_000, // Postgres 模式每支都要先建 schema、直接查庫要開子程序，比 SQLite 慢
  workers: Number(process.env.PW_WORKERS) || (process.env.CI ? 1 : 2),
  outputDir: './test-results',
  use: { channel: 'chrome', locale: 'zh-TW', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
});
