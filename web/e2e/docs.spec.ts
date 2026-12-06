// 文件知識庫畫面測試（舊版 public/ 與新版 dist/ 共跑）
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

test('文件與知識庫分頁載入與切換', async ({ page, server }) => {
  await loginAndGo(page, server, `/p/${encodeURIComponent('預設專案')}/files`);
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('body')).toContainText(/知識庫|Knowledge base|專案文件|Project docs/);

  await page.getByRole('tab', { name: /專案文件|Project docs/ }).click();
  await expect(page.locator('body')).toContainText(/專案文件|Project docs/);

  await page.getByRole('tab', { name: /訊息附件|Attachments/ }).click();
  await expect(page.locator('body')).toContainText(/訊息附件|Attachments/);
});

test('知識庫英文介面正常載入', async ({ page, server }) => {
  await loginAndGo(page, server, `/p/${encodeURIComponent('預設專案')}/files`, 'en');
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('body')).toContainText(/Knowledge base|Search/);
});

test.describe('文件知識庫並排截圖', () => {
  const out = process.env.SHOTS;
  test.skip(!out, '只在要出比對截圖時跑');
  test.use({ viewport: { width: 1280, height: 800 } });
  for (const lang of ['zh', 'en']) {
    test(`知識庫 ${lang}`, async ({ page, server }) => {
      await loginAndGo(page, server, `/p/${encodeURIComponent('預設專案')}/files`, lang);
      await page.getByRole('tab', { name: /知識庫|Knowledge base/ }).click();
      await page.waitForTimeout(800);
      fs.mkdirSync(out!, { recursive: true });
      await page.screenshot({ path: `${out}/kb-${lang}-${react ? 'react' : 'old'}.png` });
    });
    test(`專案文件 ${lang}`, async ({ page, server }) => {
      await loginAndGo(page, server, `/p/${encodeURIComponent('預設專案')}/files`, lang);
      await page.getByRole('tab', { name: /專案文件|Project docs/ }).click();
      await page.waitForTimeout(800);
      fs.mkdirSync(out!, { recursive: true });
      await page.screenshot({ path: `${out}/docs-${lang}-${react ? 'react' : 'old'}.png` });
    });
  }
});
