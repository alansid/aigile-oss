import { expect } from '@playwright/test';
import { openApp, setup } from './board-helpers';
import { test } from './server';

test('the desktop admin directory replaces the project sidebar until leaving settings', async ({
  page,
  server,
}) => {
  await setup(server);
  await page.setViewportSize({ width: 1280, height: 860 });
  await openApp(page, server, '/admin');
  const directory = page.locator('.sidebar #admin-directory .adm-nav');
  await expect(directory).toBeVisible();
  await expect(page.locator('.adm-nav:visible')).toHaveCount(1);
  await expect(page.locator('#desktop-projects')).toBeHidden();
  await directory.locator('[data-adm="accounts"]').click();
  await expect(page).toHaveURL(/\/admin\/accounts$/);
  await directory.locator('.adm-exit').click();
  await expect(directory).toHaveCount(0);
  await expect(page.locator('#desktop-projects')).toBeVisible();
});
