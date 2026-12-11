// 原 scripts/password-forgot-ui-test.js：個人設定 › 帳號密碼「忘記目前密碼？」（裝置登入才出現）
import { expect, type Page } from '@playwright/test';
import { test, type Server } from './server';
import { noHScroll, ok, request, tokenLogin } from './settings-helpers';

const PW = 'correct horse 1';
const PW2 = 'battery staple 2';

async function seed(server: Server) {
  const owner = (await ok(server, null, '/api/join', 'POST', { name: '林志明', role: 'PO' })).token;
  // 用裝置登入（登入碼直接用不會出現這個選項）
  const device = (await ok(server, null, '/api/auth/code', 'POST', { code: owner })).token;
  await ok(server, device, '/api/me/password', 'PUT', {
    username: 'yuchih',
    newPassword: PW,
    newPasswordAgain: PW,
  });
  const other = (await ok(server, null, '/api/auth/password', 'POST', { username: 'yuchih', password: PW }))
    .token;
  return { device, other };
}

// 桌面寬度開個人設定，再縮到手機寬看版面
async function openAccount(page: Page) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.locator('.topbar .av-btn').click();
  await page.locator('#av-menu [data-av="settings"], #av-menu .av-head').first().click();
  await page.locator('#st-acct').click();
  await expect(page.locator('#pwd-set-form')).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
}

test('忘記目前密碼：切換模式、確認框、其他裝置登出、安全通知與英文', async ({ page, server }) => {
  const { device, other } = await seed(server);
  await tokenLogin(page, server, device, '/p/main/messages');
  await openAccount(page);

  const form = page.locator('#pwd-set-form');
  const username = form.locator('[name="username"]');
  const submit = form.locator('button[type="submit"]');
  const currentField = page.locator('#pwd-cur-l');
  const forgotNote = page.locator('#pwd-forgot-on');
  await expect(currentField).toBeVisible();
  await expect(page.locator('#pwd-forgot-cur')).toBeVisible();
  await expect(forgotNote).toBeHidden();
  await expect(username).toBeEnabled();
  await expect(page.locator('#pwd-forgot')).toContainText(
    /忘了目前密碼：在這台按上面的「忘記目前密碼？」直接設新的。\s*完全登不進來時/,
  );
  expect(await noHScroll(page)).toBe(true);

  await page.locator('#pwd-forgot-cur').click();
  await expect(currentField).toBeHidden();
  await expect(forgotNote).toBeVisible();
  await expect(page.locator('#pwd-forgot-cur')).toBeHidden();
  await expect(username).toBeDisabled();
  await expect(page.locator('#pwd-user-hint')).toHaveText('這個模式只能改密碼');
  await expect(submit).toHaveText('設新密碼');
  await expect(form.locator('[name="newPassword"]')).toBeFocused();

  await page.locator('#pwd-forgot-back').click();
  await expect(currentField).toBeVisible();
  await expect(forgotNote).toBeHidden();
  await expect(username).toBeEnabled();
  await page.locator('#pwd-forgot-cur').click();

  await form.locator('[name="newPassword"]').fill(PW2);
  await form.locator('[name="again"]').fill(PW2);
  await submit.click();
  const confirm = page.locator('.confirm-root');
  await expect(confirm.locator('.confirm-list li')).toHaveCount(3);
  for (const text of [
    '不用目前密碼，直接設新密碼？',
    '你其他所有裝置',
    '都會登出',
    '這台不會登出',
    '舊的登入碼會失效',
    '安全通知',
  ]) {
    await expect(confirm).toContainText(text);
  }
  await confirm.locator('[data-ok]').click();
  await expect(page.locator('#pwd-status')).toContainText(/已設新密碼.*另外 \d+ 台裝置已登出/);
  await expect(currentField).toBeVisible();
  await expect(username).toBeEnabled();
  await expect(submit).toHaveText('儲存');

  // 伺服器狀態：另一台被登出、新密碼可以登入、舊密碼不行
  expect((await request(server, other, '/api/me')).status).toBe(401);
  const login = (password: string) =>
    request(server, null, '/api/auth/password', 'POST', { username: 'yuchih', password });
  expect((await login(PW)).status).toBeGreaterThanOrEqual(400);
  expect((await login(PW2)).status).toBe(200);

  await page.goto(`${server.url}/p/main/inbox`);
  await page.locator('[data-inbox-notices]').click();
  const note = page.locator('.sec-note').filter({ hasText: '重設了你的密碼' });
  await expect(note).toContainText(
    /用一台已登入的裝置（[^）]+）重設了你的密碼，沒有填目前密碼 · [^。]+。其他裝置都已登出。/,
  );
  await expect(note).not.toContainText('在這台裝置');

  await page.evaluate(() => localStorage.setItem('aigile-lang', 'en'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.locator('[data-inbox-notices]').click();
  await expect(page.locator('.sec-note').first()).toBeVisible();
  await expect(page.locator('.sec-note').filter({ hasText: 'password was reset' })).toContainText(
    /Your password was reset from a signed-in device \([^)]+\) without entering the current password/,
  );
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await openAccount(page);
  await expect(page.locator('#pwd-forgot-cur')).toHaveText('Forgot current password?');
  const help = page.locator('#pwd-forgot');
  await expect(help).toContainText(
    /Forgot your current password\? On this device[\s\S]*If you can't sign in at all/,
  );
  expect((await help.innerText()).replace(/林志明|管理員/g, '')).not.toMatch(/[一-鿿]/);
  await page.locator('#pwd-forgot-cur').click();
  await expect(submit).toHaveText('Set new password');
  await expect(page.locator('#pwd-user-hint')).toHaveText('Only the password can be changed here');
});
