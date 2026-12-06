// 設定甲（管理員設定與專案設定框架/分頁）畫面測試（舊版 public/ 與新版 dist/ 共跑）
import fs from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { admin, passwordLogin, react, test, type Server } from './server';

async function apiGet(server: Server, path: string, token: string) {
  const res = await fetch(`${server.url}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  return res.json();
}

async function loginAndGo(page: Page, server: Server, path: string, lang = 'zh') {
  await server.createAdmin();
  await page.addInitScript(l => localStorage.setItem('aigile-lang', l), lang);
  await page.goto(server.url);
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  await page.goto(`${server.url}${path}`);
}

test('管理員設定頁載入與切換分頁', async ({ page, server }) => {
  await loginAndGo(page, server, '/admin');
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('body')).toContainText(/管理員設定|Admin settings/);

  await page.locator('[data-adm="projects"]').click();
  await expect(page.locator('body')).toContainText('預設專案');

  await page.locator('[data-adm="audit"]').click();
  await expect(page.locator('body')).toContainText(/儲存空間|Storage/);
});

test('管理員設定英文介面正常載入', async ({ page, server }) => {
  await loginAndGo(page, server, '/admin', 'en');
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('body')).toContainText(/Admin settings|Workspace/);
});

test('專案設定框架與分頁載入', async ({ page, server }) => {
  await loginAndGo(page, server, `/p/${encodeURIComponent('預設專案')}/settings`);
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('body')).toContainText(/基本資料|Basics/);
  await expect(page.locator('body')).toContainText('預設專案');

  await page.locator('[data-settings-section="approval-rules"]').click();
  await expect(page.locator('body')).toContainText(/起點範本|Starting templates/);

  await page.locator('[data-settings-section="knowledge"]').click();
  await expect(page.locator('body')).toContainText(/知識庫整理 AI|Knowledge base AI/);
});

test('管理員邀請建立、重新產生與作廢（實寫伺服器）', async ({ page, server }) => {
  const token = await server.createAdmin();
  await page.addInitScript(l => localStorage.setItem('aigile-lang', l), 'zh');
  await page.goto(server.url);
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  await page.goto(`${server.url}/admin/invites`);

  await page.getByRole('button', { name: /邀請新的人/ }).click();
  await page.locator('#inv-new input[name="name"]').fill('實測受邀者');
  await page.getByRole('button', { name: /產生邀請連結/ }).click();
  await expect(page.locator('.inv-url')).toBeVisible();

  const list1 = (await apiGet(server, '/api/invites', token)) as {
    items: { name: string; status: string }[];
  };
  expect(list1.items.some(i => i.name === '實測受邀者' && i.status === '有效')).toBe(true);

  await page.locator('.modal').getByRole('button', { name: /作廢/ }).click();
  if (!react) {
    await page.locator('.confirm-root').getByRole('button', { name: '作廢' }).click();
  }
  await expect
    .poll(async () => {
      const list2 = (await apiGet(server, '/api/invites', token)) as {
        items: { name: string; status: string }[];
      };
      return list2.items.find(i => i.name === '實測受邀者')?.status;
    })
    .toBe('已取消');
});

test('專案設定基本資料修改並寫入伺服器', async ({ page, server }) => {
  const token = await server.createAdmin();
  await page.addInitScript(l => localStorage.setItem('aigile-lang', l), 'zh');
  await page.goto(server.url);
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  await page.goto(`${server.url}/p/${encodeURIComponent('預設專案')}/settings/basics`);

  const desc = page.locator('textarea[name="description"]');
  await desc.fill('E2E 寫入驗證說明');
  if (react) {
    await page.getByRole('button', { name: '儲存' }).click();
  } else {
    await page.locator('[data-settings-save]').click();
  }
  await expect
    .poll(async () => {
      const res = (await apiGet(server, '/api/projects', token)) as {
        items: { id: string; description?: string }[];
      };
      return res.items.find(p => p.id === '預設專案')?.description;
    })
    .toBe('E2E 寫入驗證說明');
});

test.describe('設定甲並排截圖', () => {
  const out = process.env.SHOTS;
  test.skip(!out, '只在要出比對截圖時跑');
  test.use({ viewport: { width: 1280, height: 800 } });
  for (const lang of ['zh', 'en']) {
    test(`管理員設定 ${lang}`, async ({ page, server }) => {
      await loginAndGo(page, server, '/admin/projects', lang);
      await page.waitForTimeout(800);
      fs.mkdirSync(out!, { recursive: true });
      await page.screenshot({ path: `${out}/admin-${lang}-${react ? 'react' : 'old'}.png` });
    });
    test(`專案設定 ${lang}`, async ({ page, server }) => {
      await loginAndGo(page, server, `/p/${encodeURIComponent('預設專案')}/settings/basics`, lang);
      await page.waitForTimeout(800);
      fs.mkdirSync(out!, { recursive: true });
      await page.screenshot({
        path: `${out}/proj-settings-${lang}-${react ? 'react' : 'old'}.png`,
      });
    });
  }
});
