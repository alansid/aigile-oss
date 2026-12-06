import { expect } from '@playwright/test';
import { admin, passwordLogin, test } from './server';

test('空群組：建立群組後直接進主畫面', async ({ page, server }) => {
  await page.goto(server.url);
  await expect(page.getByRole('heading', { name: '建立群組' })).toBeVisible();
  await page.locator('#join-form [name=name]').fill(admin.name);
  await page.getByTestId('cred-username').fill('abc');
  await expect(page.locator('#jn-user-hint')).toHaveText('至少 4 個字');
  await page.getByTestId('cred-username').fill(admin.username);
  await page.getByTestId('cred-password').fill(admin.password);
  await page.getByTestId('cred-passwordAgain').fill(admin.password);
  await page.locator('#join-submit').click();
  await expect(page.getByTestId('app')).toBeVisible();
});

test('帳號密碼：錯的顯示原因並留在登入頁，對的進主畫面，重新整理仍登入', async ({ page, server }) => {
  await server.createAdmin();
  await page.goto(server.url);
  await passwordLogin(page, admin.username, 'wrong-password');
  await expect(page.getByTestId('login-password-error')).not.toBeEmpty();
  await expect(page.getByTestId('join')).toBeVisible();
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('app')).toBeVisible();
});

test('登入碼分頁：錯的顯示原因，對的進主畫面', async ({ page, server }) => {
  const token = await server.createAdmin();
  await page.goto(server.url);
  await page.locator('#login-more').click();
  await page.getByTestId('login-tab-code').click();
  await page.getByTestId('login-code').fill('nope');
  await page.getByTestId('login-code-submit').click();
  await expect(page.getByTestId('login-code-error')).not.toBeEmpty();
  await page.getByTestId('login-code').fill(token);
  await page.getByTestId('login-code-submit').click();
  await expect(page.getByTestId('app')).toBeVisible();
});

test('瀏覽器存的登入碼失效：回登入頁', async ({ page, server }) => {
  await server.createAdmin();
  await page.addInitScript(() => localStorage.setItem('aigile-switch-token', 'gone'));
  await page.goto(server.url);
  await expect(page.getByTestId('join')).toBeVisible();
  await expect(page.getByTestId('login-password')).toBeVisible();
});

test('英文介面', async ({ page, server }) => {
  await server.createAdmin();
  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'en'));
  await page.goto(server.url);
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(page.getByTestId('login-password-submit')).toHaveText('Log in');
  const text = (await page.locator('#join').innerText()).replace('中文', '');
  expect(text).not.toMatch(/[一-鿿]/);
});

test.describe('邀請', () => {
  test('被邀請的人設帳密加入', async ({ page, server }) => {
    const token = await server.createAdmin();
    const invite = await server.post('/api/invites', { name: '陳大文', projects: [] }, token);
    await page.goto(server.url + new URL(invite.url ?? invite.link, server.url).pathname);
    await expect(page.getByTestId('invite-name')).toHaveValue('陳大文');
    await page.getByTestId('cred-username').fill('david.chen');
    await page.getByTestId('cred-password').fill(admin.password);
    await page.getByTestId('cred-passwordAgain').fill(admin.password);
    await page.getByTestId('invite-submit').click();
    await expect(page.getByTestId('app')).toBeVisible();
  });

  test('失效的連結', async ({ page, server }) => {
    await server.createAdmin();
    await page.goto(server.url + '/invite/not-a-link');
    await expect(page.getByTestId('invite-gone')).toBeVisible();
  });
});

test.describe('預設管理員', () => {
  test.use({ env: { AIGILE_TEST_PROJECTS: '0', ADMIN_PASSWORD: '' } });

  test('第一次登入要先改帳號密碼', async ({ page, server }) => {
    await page.goto(server.url);
    await passwordLogin(page, 'admin', 'admin');
    await expect(page.getByTestId('must-change')).toBeVisible();
    await page.getByTestId('must-change-current').fill('admin');
    await page.getByTestId('cred-username').fill('boss.lin');
    await page.getByTestId('cred-password').fill(admin.password);
    await page.getByTestId('cred-passwordAgain').fill(admin.password);
    await page.getByTestId('must-change-submit').click();
    await expect(page.locator('.mc-user')).toHaveText('boss.lin');
    // 按完成後自動打開第一次設定引導（舊版與新版都是）
    await page
      .locator('.mc-user')
      .locator('xpath=ancestor::*[.//button][1]')
      .locator('button')
      .last()
      .click();
    await expect(page.getByRole('dialog', { name: '第一次設定' })).toBeVisible();
  });
});
