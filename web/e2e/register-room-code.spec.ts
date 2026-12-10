// 原 scripts/first-run-e2e-ui-test.js 的 C 段：設了群組密碼時註冊，沒填和填錯被擋、打的字留著、填對能進
import { expect } from '@playwright/test';
import { test } from './server';

test.use({ env: { ROOM_CODE: 'garden-77' } });

test('群組密碼：沒填、填錯被擋，填對就能註冊', async ({ page, server }) => {
  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'zh'));
  await page.goto(`${server.url}/login`);
  // 全新的站可能直接就是註冊表單，有帳號的站要先按「自己註冊」
  const form = page.locator('#join-form');
  const self = page.locator('#self-join');
  await expect(form.or(self).first()).toBeVisible();
  if (await self.isVisible()) await self.click();
  await form.locator('[name="name"]').fill('張美玲');
  const role = form.locator('[name="role"]');
  if (await role.isVisible()) await role.fill('QA');
  await page.locator('#jn-user').fill('mei.ling');
  await page.locator('#jn-pwd').fill('pass-word-4');
  await page.locator('#jn-again').fill('pass-word-4');
  const submit = page.locator('#join-submit');
  const error = page.locator('#join-error');

  await submit.click();
  await expect(error).toHaveText('請輸入群組密碼');
  await form.locator('[name="roomCode"]').fill('wrong-code');
  await submit.click();
  await expect(error).toContainText('群組密碼錯誤');
  await expect(page.locator('#jn-user')).toHaveValue('mei.ling');
  await form.locator('[name="roomCode"]').fill('garden-77');
  await submit.click();
  await expect(page.locator('#app')).toBeVisible();
});
