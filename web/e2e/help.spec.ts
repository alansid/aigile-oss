// 說明導覽與版本紀錄畫面測試（舊版 public/ 與新版 dist/ 共跑）
import fs from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { admin, passwordLogin, react, test, type Server } from './server';

async function loginAndGo(page: Page, server: Server, path: string, lang = 'zh') {
  await server.createAdmin();
  await page.addInitScript(l => localStorage.setItem('aigile-lang', l), lang);
  await page.goto(server.url);
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  await page.goto(`${server.url}${path}`);
}

test('說明目錄與章節載入', async ({ page, server }) => {
  await loginAndGo(page, server, '/help');
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('body')).toContainText(/說明|Help/);
  await expect(page.locator('.help-toc')).toBeVisible();

  await page.locator('.help-toc a').first().click();
  await expect(page.locator('.help-ch')).toBeVisible();
});

test('說明頁英文介面正常載入', async ({ page, server }) => {
  await loginAndGo(page, server, '/help', 'en');
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('body')).toContainText('Help');
  await expect(page.locator('.help-toc')).toBeVisible();
});

test('版本紀錄與流程圖分頁載入', async ({ page, server }) => {
  await loginAndGo(page, server, '/releases');
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('body')).toContainText(/版本紀錄|Releases/);

  await page.getByRole('tab', { name: /流程圖|Flows/ }).click();
  await expect(page.locator('.md-doc')).toBeVisible();
});

test.describe('說明導覽並排截圖', () => {
  const out = process.env.SHOTS;
  test.skip(!out, '只在要出比對截圖時跑');
  test.use({ viewport: { width: 1280, height: 800 } });
  for (const lang of ['zh', 'en']) {
    test(`說明頁 ${lang}`, async ({ page, server }) => {
      await loginAndGo(page, server, '/help', lang);
      await page.waitForTimeout(800);
      fs.mkdirSync(out!, { recursive: true });
      await page.screenshot({ path: `${out}/help-${lang}-${react ? 'react' : 'old'}.png` });
    });
    test(`版本紀錄 ${lang}`, async ({ page, server }) => {
      await loginAndGo(page, server, '/releases', lang);
      await page.waitForTimeout(800);
      fs.mkdirSync(out!, { recursive: true });
      await page.screenshot({ path: `${out}/releases-${lang}-${react ? 'react' : 'old'}.png` });
    });
  }
});
