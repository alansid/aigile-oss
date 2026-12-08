import { expect } from '@playwright/test';
import { admin, passwordLogin, test } from './server';

for (const lang of ['zh', 'en'] as const) {
  test(`platform template groups and usage ${lang}`, async ({ page, server }, testInfo) => {
    test.skip(process.env.WEB !== 'react', '舊版沒有這個畫面');
    test.setTimeout(120_000);
    await server.createAdmin();
    await page.addInitScript(value => {
      localStorage.setItem('aigile-lang', value);
      if (value === 'en') localStorage.setItem('aigile-switch-theme', 'dark');
    }, lang);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(server.url);
    await passwordLogin(page, admin.username, admin.password);
    await expect(page.getByTestId('app')).toBeVisible();
    await page.goto(`${server.url}/admin/group`);
    if (!process.env.AUDIT_BEFORE) {
      await page.route('**/api/flow-ext/templates', async route => {
        const response = await route.fetch();
        const body = await response.json();
        body.items.push({
          id: 'sample-owned',
          name: 'Fixture template',
          scope: 'platform',
          kind: 'notify',
          auth: 'none',
          usedBy: [
            { id: 'c1', name: 'Fixture connection' },
            { id: 'c2', name: 'Connection two' },
            { id: 'c3', name: 'Connection three' },
            { id: 'c4', name: 'Connection four' },
          ],
        });
        await route.fulfill({ response, json: body });
      });
    }
    const box = page.locator('[data-platform-templates]');
    await box.getByRole('button', { name: /管理範本|Manage templates/ }).click();
    await expect(box.getByTestId('flow-templates-tab')).toBeVisible();
    await box.scrollIntoViewIfNeeded();
    await box.locator('..').screenshot({ path: testInfo.outputPath(`platform-templates-${lang}.png`) });
    if (process.env.AUDIT_BEFORE) return;
    await expect(
      box.getByText(lang === 'zh' ? '平台自建' : 'Platform templates', { exact: true }),
    ).toBeVisible();
    await expect(box.getByText(lang === 'zh' ? '內建' : 'Built-in', { exact: true })).toBeVisible();
    await expect(
      box.getByText(lang === 'zh' ? '沒有連線使用' : 'No connection uses it').first(),
    ).toBeVisible();
    const row = box.getByRole('row').filter({ hasText: 'Slack' });
    await expect(row.getByRole('button', { name: lang === 'zh' ? '複製' : 'Copy' })).toBeVisible();
    await expect(row.locator('.fa-main')).toHaveCSS('display', 'flex');
    const used = box.getByRole('row').filter({ hasText: 'Fixture template' });
    await expect(used).toContainText('Fixture connection');
    await used.getByText(lang === 'zh' ? '查看全部連線' : 'Show all connections').click();
    await expect(used.getByText('Connection four')).toBeVisible();
    await expect(used.getByRole('button', { name: lang === 'zh' ? '刪除' : 'Delete' })).toBeDisabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  });
}
