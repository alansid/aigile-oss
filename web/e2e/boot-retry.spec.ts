import { expect } from '@playwright/test';
import { call, openApp } from './board-helpers';
import { test } from './server';

test('startup retries network errors and signs out only after an invalid session', async ({
  page,
  server,
}) => {
  test.setTimeout(75_000);
  await server.createAdmin();
  await openApp(page, server, '/hub');
  const token = () => page.evaluate(() => localStorage.getItem('aigile-switch-token'));
  const original = await token();
  expect(original).toBeTruthy();
  const retryCounter = () => page.evaluate(() => sessionStorage.getItem('aigile-boot-retry'));
  const boot = page.locator('#boot');
  const app = page.getByTestId('app');
  const login = page.locator('#join');

  let remainingFailures = 1;
  let failures = 0;
  await page.route('**/api/me', route => {
    if (remainingFailures <= 0) return route.continue();
    remainingFailures--;
    failures++;
    return route.abort('connectionrefused');
  });
  await page.reload();
  await expect(app).toBeVisible({ timeout: 20_000 });
  await expect(boot).toBeHidden();
  expect(failures).toBe(1);
  expect(await token()).toBe(original);
  expect(await retryCounter()).toBeNull();

  remainingFailures = 99;
  failures = 0;
  await page.reload();
  const refresh = boot.getByRole('button', { name: '重新整理' });
  await expect(refresh).toBeVisible({ timeout: 20_000 });
  await expect(boot).toContainText('載入失敗');
  await expect(login).toBeHidden();
  expect(failures).toBe(3);
  expect(await token()).toBe(original);

  remainingFailures = 0;
  await refresh.click();
  await expect(app).toBeVisible({ timeout: 20_000 });
  await expect(boot).toBeHidden();
  expect(await retryCounter()).toBeNull();

  await call(server, original!, '/api/auth/logout', 'POST');
  // 登出後背景輪詢／即時連線收到 401 可能同步觸發 location.replace('/')，與手動 reload 競態屬預期導向
  await page.reload().catch(err => {
    if (!/ERR_ABORTED|frame was detached/i.test(String(err))) throw err;
  });
  await expect(login).toBeVisible({ timeout: 20_000 });
  expect(await token()).toBeNull();
});
