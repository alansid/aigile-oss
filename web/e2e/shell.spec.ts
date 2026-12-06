import fs from 'node:fs';
import { expect } from '@playwright/test';
import { admin, passwordLogin, react, test } from './server';

test('登出：確認後回登入頁', async ({ page, server }) => {
  await server.createAdmin();
  await page.goto(server.url);
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  await page.getByTestId('avatar-button').first().click();
  await page.getByTestId('logout').click();
  await page.getByTestId('confirm-ok').click();
  await expect(page.getByTestId('login-password')).toBeVisible();
});

test.describe('外框比對', () => {
  const out = process.env.SHOTS;
  test.skip(!out, '只在要出比對截圖時跑');
  test.use({ viewport: { width: 1280, height: 800 } });
  for (const lang of ['zh', 'en'])
    test(`我的 AI ${lang}`, async ({ page, server }) => {
      const token = await server.createAdmin();
      await server.post('/api/projects', { name: '平台' }, token);
      await page.addInitScript(l => localStorage.setItem('aigile-lang', l), lang);
      await page.goto(server.url);
      await passwordLogin(page, admin.username, admin.password);
      await expect(page.getByTestId('app')).toBeVisible();
      await page.goto(server.url + '/my-ai');
      await expect(page.getByTestId('avatar-button').first()).toBeVisible();
      await page.waitForTimeout(1500); // 只為截圖：等舊版把名單、人數畫完
      const name = `${out}/shell-${lang}-${react ? 'react' : 'old'}`;
      await page.screenshot({ path: name + '.png' });
      fs.writeFileSync(name + '.txt', (await page.getByTestId('app').innerText()).replace(/\n+/g, '\n'));
    });
});
