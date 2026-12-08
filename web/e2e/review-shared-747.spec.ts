// PLAT-747：專案設定拿掉「審查」區，四個共用開關搬到流程頁收合的「審查共用設定」；固定規則寫在步驟審查設定旁
import { expect } from '@playwright/test';
import { call, setup } from './board-helpers';
import { react, test } from './server';
import { tokenLogin } from './settings-helpers';

const PROJECT = '預設專案';

test.skip(!react, 'React only');

test('審查區拿掉，共用開關在流程頁收合區、存了值對', async ({ page, server }) => {
  const s = await setup(server);
  const P = encodeURIComponent(PROJECT);
  await page.setViewportSize({ width: 1280, height: 860 });
  await tokenLogin(page, server, s.token, '/p/main/settings/workflow');
  // 設定側欄沒有「審查」
  const nav = page.locator('.settings-nav, nav').first();
  await expect(page.getByTestId('workflow-settings-tab')).toBeVisible();
  await expect(nav).not.toContainText(/^審查$/m);
  await expect(page.getByRole('link', { name: '審查', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '審查', exact: true })).toHaveCount(0);
  // 預設收起來；打開有四項
  const fold = page.getByTestId('review-shared');
  await expect(fold).toBeVisible();
  await expect(fold.locator('.rv-set')).not.toBeVisible();
  await fold.locator('summary').click();
  await expect(fold).toContainText('不能審自己 AI 寫的');
  await expect(fold).toContainText('固定規則：審查者不能是作者');
  await expect(fold).toContainText('允許 Git 主機找不到版本時由送審工具補傳');
  await expect(fold).toContainText('允許送審時附 diff 檔');
  await expect(fold).toContainText('人審通過時');
  // 改兩項、存，API 值照改
  const before = (await call(server, s.token, `/api/projects/${P}/review-settings`)).settings;
  await fold.locator('[data-rv-set="notOwner"]').click();
  await fold.locator('[data-rv-set="humanPass"]').nth(1).click();
  await fold.locator('[data-settings-save]').click();
  await expect(fold.locator('[data-settings-save]')).toHaveCount(0);
  const after = (await call(server, s.token, `/api/projects/${P}/review-settings`)).settings;
  expect(after.notOwner).toBe(!before.notOwner);
  expect(after.humanPass).toBe('combined');
  // 重新整理後值還在
  await page.reload();
  await page.getByTestId('review-shared').locator('summary').click();
  await expect(page.getByTestId('review-shared').locator('[data-rv-set="notOwner"]')).toHaveAttribute(
    'aria-checked',
    String(after.notOwner),
  );
});

test('英文介面沒有殘留中文', async ({ page, server }) => {
  const s = await setup(server);
  await page.addInitScript(l => localStorage.setItem('aigile-lang', l), 'en');
  await tokenLogin(page, server, s.token, '/p/main/settings/workflow');
  const fold = page.getByTestId('review-shared');
  await fold.locator('summary').click();
  await expect(fold).toContainText('Shared review settings');
  await expect(fold).toContainText('Fixed rule: the reviewer cannot be the author');
  expect(await fold.innerText()).not.toMatch(/[㐀-鿿]/);
});
