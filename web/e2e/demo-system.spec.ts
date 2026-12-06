// scripts/demo-ui-test.js 的「系統與備份」部分（第一次設定引導那段還沒轉，舊測試保留）
import { expect } from '@playwright/test';
import { test } from './server';
import { noHScroll, ok, tokenLogin } from './settings-helpers';

test('系統與備份：清除示範資料保留真資料，之後能再載入', async ({ page, server }) => {
  const code = (await ok(server, null, '/api/join', 'POST', { name: '王小明', role: 'PO' })).token;
  const boss = (await ok(server, null, '/api/auth/code', 'POST', { code })).token;
  const realProject = (await ok(server, boss, '/api/me')).projects[0];
  await ok(server, boss, '/api/cards', 'POST', { requestId: 'real1', project: realProject, title: '真的卡' });
  const demo = await ok(server, boss, '/api/admin/demo', 'POST', {});
  const status = async () => (await ok(server, boss, '/api/admin/demo')) as { loaded: boolean };

  await page.setViewportSize({ width: 375, height: 800 });
  await tokenLogin(page, server, boss, '/admin/system');
  const clear = page.locator('[data-demo="clear"]');
  await expect(clear).toBeVisible();
  expect(await noHScroll(page)).toBe(true);
  await clear.click();
  await page.locator('.modal').getByRole('button', { name: '清除', exact: true }).click();
  await expect.poll(async () => (await status()).loaded).toBe(false);
  expect((await ok(server, boss, '/api/me')).projects).not.toContain(demo.projectId);
  const cards = await ok(server, boss, `/api/cards?project=${encodeURIComponent(realProject)}`);
  expect(cards.items.filter((c: { title: string }) => c.title === '真的卡')).toHaveLength(1);

  await page.waitForTimeout(2000); // 舊版清除後會自動重新整理
  await page.goto(`${server.url}/admin/system`);
  await page.locator('[data-demo="load"]').click();
  await expect.poll(async () => (await status()).loaded).toBe(true);
  await expect(clear).toBeVisible();
});
