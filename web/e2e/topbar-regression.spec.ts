import { expect } from '@playwright/test';
import { openApp, setup } from './board-helpers';
import { test } from './server';

test('project topbar fits at desktop and mobile widths', async ({ page, server }) => {
  await setup(server);
  await page.setViewportSize({ width: 1280, height: 860 });
  await openApp(page, server);
  for (const [route, title] of [
    ['messages', '訊息'],
    ['work', '看板'],
    ['inbox', '要你處理'],
    ['team', '團隊'],
    ['files', '文件'],
    ['overview', '概觀'],
  ]) {
    await page.goto(`${server.url}/p/main/${route}`);
    await expect(page.locator('#topbar-title')).toHaveText(title);
    expect(
      await page.locator('.topbar').evaluate(el => el.getBoundingClientRect().height),
    ).toBeLessThanOrEqual(60);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1281);
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`${server.url}/p/main/messages`);
  await expect(page.locator('.topbar')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(376);
});

test('message filter returns focus after Escape and uses English labels', async ({ page, server }) => {
  await setup(server);
  await page.setViewportSize({ width: 1520, height: 900 });
  await openApp(page, server, '/p/main/messages', 'en');
  await expect(page.locator('#topbar-title')).toHaveText('Messages');
  const toggle = page.locator('.topbar .tb-filter-btn');
  const drawer = page.locator('#msg-flt-drawer');
  await expect(toggle).toHaveText('Filter ▾');
  await expect(toggle).toHaveAttribute('aria-controls', 'msg-flt-drawer');
  await expect(drawer).toBeHidden();
  await toggle.click();
  await expect(drawer).toBeVisible();
  await expect(toggle).toHaveText('Filter ▴');
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(toggle).toBeFocused();
});
