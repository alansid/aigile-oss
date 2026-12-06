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

test('英文文件頂列、知識庫空狀態與附件保留說明', async ({ page, server }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await loginAndGo(page, server, '/p/main/files', 'en');
  const tabs = page.locator('#tb-page').getByRole('tablist');
  await expect(tabs.getByRole('tab')).toHaveText([
    '📚 Knowledge base',
    'Project docs',
    'Message attachments',
  ]);

  const files = page.locator('#files-list');
  const topActions = page.locator('#tb-act');
  await expect(topActions.getByRole('button', { name: 'New folder' })).toBeVisible();
  await expect(topActions.getByRole('button', { name: 'Upload', exact: true })).toBeVisible();
  await expect(files.locator('.empty-box')).toContainText('No files yet.');
  await expect(files.locator('.empty-box').getByRole('button', { name: 'Upload file' })).toBeVisible();
  await expect(files).toContainText("AI doesn't organize or search them");
  await expect(files).toContainText(/Do not upload customers[’'] personal data/);
  await expect(files).toContainText(/Folders can be up to \d+ levels deep/);
  await expect(files.locator('[data-workspace-doc-usage]')).toContainText(
    'Project documents in this workspace use',
  );
  const changeLog = files.getByText('Change log', { exact: true });
  await expect(changeLog.locator('.ui-chev')).toBeVisible();
  await changeLog.click();
  await expect(files.locator('details.audit')).toHaveAttribute('open', '');

  await tabs.getByRole('tab', { name: /Knowledge base/ }).click();
  await expect(files.locator('.warn-box')).toContainText("Don't upload customer personal data");
  await expect(page.locator('#kb-q')).toHaveAttribute('placeholder', /annual leave, WFH, lodging/);
  const empty = files.locator('.kb-empty');
  await expect(empty.locator('.kb-empty-ic svg')).toBeVisible();
  await expect(empty).toContainText('The knowledge base is empty');
  await expect(empty).toContainText('Regular project files are not.');
  await expect(empty.getByRole('button', { name: 'Upload to knowledge base' })).toBeVisible();
  await expect(empty.getByRole('button', { name: 'Pick from Project docs' })).toBeVisible();
  expect((await empty.getByRole('link').boundingBox())!.y).toBeGreaterThan(
    (await empty.getByRole('button', { name: 'Pick from Project docs' }).boundingBox())!.y,
  );

  await tabs.getByRole('tab', { name: 'Message attachments' }).click();
  await expect(files.locator('[data-file-ttl="note"]')).toContainText(
    'A change only applies to later uploads',
  );
  await expect(files.locator('.file-list')).toContainText(
    'No documents yet. Use Upload in the upper right or the attachment button beside the input.',
  );
  const audit = files.getByText('Audit log', { exact: true });
  await expect(audit.locator('.ui-chev')).toBeVisible();
  await audit.click();
  await expect(files.locator('details.audit')).toHaveAttribute('open', '');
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
