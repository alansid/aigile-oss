// 原 scripts/register-cred-ui-test.js：自己註冊、邀請連結都要設帳號密碼，之後用帳密登入
// 正式啟動模式（有預設管理員）
import { expect, type Page } from '@playwright/test';
import { passwordLogin, test } from './server';
import { noHScroll, ok } from './settings-helpers';

test.use({ env: { AIGILE_TEST_PROJECTS: '0' } });

test('註冊與邀請都要設帳密：欄位下即時提示、帳號重複、再用帳密登入', async ({ page, server }) => {
  test.setTimeout(90_000);
  const boss = (
    await ok(server, null, '/api/auth/password', 'POST', { username: 'admin', password: 'admin' })
  ).token;
  await ok(server, boss, '/api/me/password', 'PUT', {
    username: 'boss.lin',
    currentPassword: 'admin',
    newPassword: 'longpassword1',
    newPasswordAgain: 'longpassword1',
  });
  await ok(server, boss, '/api/setup-wizard/done', 'POST');

  const logout = async (p: Page, width = 1280) => {
    await p.setViewportSize({ width, height: 900 });
    await p.goto(`${server.url}/login`);
    await p.evaluate(() => localStorage.clear());
    await p.goto(`${server.url}/login`);
    await expect(p.locator('[name="username"]:visible').first()).toBeVisible();
  };
  const login = async (username: string, password: string) => {
    await passwordLogin(page, username, password);
    await expect(page.locator('#app')).toBeVisible();
  };

  // 1. 登入頁：預設帳號密碼；其他方式收起來
  await logout(page, 375);
  await expect(page.locator('.login-tabs')).toBeHidden();
  await page.locator('#login-more').click();
  await expect(page.locator('.login-tabs')).toBeVisible();

  // 2. 自己註冊：欄位下即時說哪裡不對
  await page.locator('#self-join').click();
  const form = page.locator('#join-form');
  await expect(form.locator('[name="username"]')).toBeVisible();
  await form.locator('[name="name"]').fill('陳大文');
  await page.locator('#jn-user').fill('ab c');
  await expect(page.locator('#jn-user-hint')).toContainText('不能有：空白');
  await page.locator('#jn-user').fill('admin');
  await expect(page.locator('#jn-user-hint')).toContainText('保留帳號');
  await page.locator('#jn-user').fill('chen.dw');
  await expect(page.locator('#jn-user-hint')).toContainText('4～30 字');
  await page.locator('#jn-pwd').fill('short');
  await expect(page.locator('#jn-pwd-hint')).toContainText('還差 3 碼');
  await page.locator('#jn-pwd').fill('pass-word-1');
  await page.locator('#jn-again').fill('pass-word-2');
  await expect(page.locator('#jn-again-hint')).toContainText('不一樣');
  await page.locator('#join-submit').click();
  await page.waitForTimeout(300);
  await expect(form).toBeVisible();
  expect(await noHScroll(page)).toBe(true);
  await page.locator('#jn-again').fill('pass-word-1');
  await page.locator('#join-submit').click();
  await expect(page.locator('#app')).toBeVisible();
  await logout(page);
  await login('chen.dw', 'pass-word-1');

  // 3. 帳號重複：伺服器錯誤顯示在帳號欄下
  await logout(page);
  await page.locator('#self-join').click();
  await form.locator('[name="name"]').fill('王小明');
  await page.locator('#jn-user').fill('chen.dw');
  await page.locator('#jn-pwd').fill('pass-word-2');
  await page.locator('#jn-again').fill('pass-word-2');
  await page.locator('#join-submit').click();
  await expect(page.locator('#jn-user-hint')).toContainText('已經有人用了');

  // 4. 邀請連結 → 設帳密 → 登入 → 登出 → 用帳密登入
  const invite = await ok(server, boss, '/api/invites', 'POST', { name: '張美玲', projects: [] });
  await page.evaluate(() => localStorage.clear());
  await page.goto(invite.url.replace(/^https?:\/\/[^/]+/, server.url));
  await expect(page.locator('#iv-user')).toBeVisible();
  await expect(page.locator('.inv-pwd legend')).toHaveText('設帳號密碼');
  const accept = page.locator('#inv-form');
  await accept.evaluate((f: HTMLFormElement) => f.requestSubmit());
  await expect(page.locator('#iv-user-hint')).toContainText('請輸入帳號');
  await page.locator('#iv-user').fill('mei.ling');
  await page.locator('#iv-pwd').fill('pass-word-4');
  await page.locator('#iv-again').fill('pass-word-4');
  await accept.evaluate((f: HTMLFormElement) => f.requestSubmit());
  await expect(page.locator('#app')).toBeVisible();
  await logout(page);
  await login('mei.ling', 'pass-word-4');
});
