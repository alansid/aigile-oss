// 流程設定、連線腳本與時間統計畫面測試（舊版 public/ 與新版 dist/ 共跑）
import fs from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { admin, passwordLogin, react, test, type Server } from './server';

async function openProjectSettings(
  page: Page,
  server: Server,
  section: 'workflow' | 'automation' | 'card-timing',
  lang = 'zh',
) {
  await server.createAdmin();
  await page.addInitScript(l => localStorage.setItem('aigile-lang', l), lang);
  await page.goto(server.url);
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  await page.goto(`${server.url}/p/${encodeURIComponent('預設專案')}/settings/${section}`);
}

test('專案設定流程分頁載入與顯示', async ({ page, server }) => {
  await openProjectSettings(page, server, 'workflow');
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('body')).toContainText(/流程|AI 自己判斷/);
});

test('專案設定連線與腳本分頁載入與顯示', async ({ page, server }) => {
  await openProjectSettings(page, server, 'automation');
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('body')).toContainText(/連線|腳本/);
});

test('專案設定時間統計分頁載入與顯示', async ({ page, server }) => {
  await openProjectSettings(page, server, 'card-timing');
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('body')).toContainText(/經過的時間|結案/);
});

test('專案設定流程分頁英文介面正常載入', async ({ page, server }) => {
  await openProjectSettings(page, server, 'workflow', 'en');
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('body')).toContainText(/Workflow|Let AI decide|Mode/);
});

test('專案設定流程編輯器可開啟', async ({ page, server }) => {
  await openProjectSettings(page, server, 'workflow');
  const editBtn = page.locator('button', { hasText: /編輯流程|Edit workflow/ }).first();
  await expect(editBtn).toBeVisible();
  await editBtn.click();
  await expect(page.locator('.modal')).toBeVisible();
  if (react) {
    const editor = page.getByTestId('workflow-editor-modal');
    await expect(editor).toContainText('選擇 AI 自己判斷時，AI 依卡片需求決定如何處理。');
    await expect(
      editor.locator('.workflow-flow-list').getByRole('button', { name: '＋ 新增流程' }),
    ).toBeVisible();
    const width = await page
      .locator('.workflow-editor-modal')
      .evaluate(el => el.getBoundingClientRect().width);
    expect(width).toBeLessThanOrEqual(960);
  }
});

test.describe('流程設定並排截圖', () => {
  const out = process.env.SHOTS;
  test.skip(!out, '只在要出比對截圖時跑');
  test.use({ viewport: { width: 1280, height: 800 } });
  for (const lang of ['zh', 'en']) {
    test(`流程分頁 ${lang}`, async ({ page, server }) => {
      await openProjectSettings(page, server, 'workflow', lang);
      await page.waitForTimeout(800);
      fs.mkdirSync(out!, { recursive: true });
      await page.screenshot({ path: `${out}/workflow-${lang}-${react ? 'react' : 'old'}.png` });
    });
  }
});
