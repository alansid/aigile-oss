// 切換專案選單：跟專案卡同寬對齊、目前專案打勾；超過 8 個專案才有搜尋框，鍵盤可以全程操作
import { expect, type Page } from '@playwright/test';
import { react, test } from './server';
import { ok, tokenLogin } from './settings-helpers';

async function expectCardWide(page: Page) {
  const card = (await page.locator('.sidebar .ph-card').boundingBox())!;
  const menu = (await page.locator('.ps-menu').boundingBox())!;
  expect(Math.abs(menu.x - card.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(menu.width - card.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(menu.y - (card.y + card.height) - 4)).toBeLessThanOrEqual(1);
}

test('project switcher: 同寬對齊、目前專案打勾，超過 8 個可以搜尋', async ({ page, server }) => {
  test.skip(!react, 'React shell only');
  test.slow();

  const admin = (await ok(server, null, '/api/join', 'POST', { name: 'AdminUser', role: 'PO' })) as {
    token: string;
  };
  const first = (
    (await ok(server, admin.token, '/api/projects')) as { items: Array<{ id: string; slug?: string }> }
  ).items[0]!;
  const slug = encodeURIComponent(first.slug || first.id);

  await page.setViewportSize({ width: 1280, height: 850 });
  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'zh'));
  await tokenLogin(page, server, admin.token, `/p/${slug}/work`);
  const swap = page.locator('.ps-btn.ph-swap');
  const menu = page.locator('.ps-menu');
  const search = menu.getByRole('combobox');

  await swap.click();
  await expect(menu).toBeVisible();
  await expectCardWide(page);
  await expect(search).toHaveCount(0);
  await expect(menu.locator('li[aria-current="true"]')).toHaveCount(1);
  await page.keyboard.press('Escape');

  for (const name of [
    '投信系統',
    '試用',
    '健康平台',
    '測試平台',
    '全委',
    '治理平台',
    '平台測試專案',
    'Trial Lab',
  ])
    await ok(server, admin.token, '/api/projects', 'POST', { name });
  await page.reload();

  await swap.click();
  await expect(search).toBeFocused();
  await expectCardWide(page);
  // 只有中間清單捲，跨專案頻道和管理專案固定在底部
  await expect(menu.locator('.ps-foot')).toContainText('跨專案頻道');
  await expect(menu.locator('.ps-foot [data-ps-manage]')).toBeInViewport();

  await search.fill('行銷');
  await expect(menu.getByRole('status')).toContainText('沒有符合「行銷」的專案');
  await page.keyboard.press('Escape');
  await expect(menu).toBeVisible();
  await expect(search).toHaveValue('');

  await search.fill('trial');
  await expect(menu.getByRole('option', { name: 'Trial Lab' })).toHaveAttribute('aria-selected', 'true');
  await search.fill('測試');
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('option', { name: '平台測試專案' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(menu).toHaveCount(0);
  await expect(page.locator('.sidebar .ph-name b')).toHaveText('平台測試專案');

  await swap.click();
  await expect(search).toHaveValue('');
  await expect(menu.locator('li[aria-current="true"]')).toContainText('平台測試專案');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(swap).toBeFocused();

  // 側欄收合：開在右邊、寬 240
  await page.locator('#side-toggle').click();
  await swap.click();
  await expect(menu).toBeVisible();
  const side = (await page.locator('.sidebar').boundingBox())!;
  const box = (await menu.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual((await swap.boundingBox())!.x + 36);
  expect(Math.round(box.width)).toBe(240);
  expect(side.width).toBeLessThan(100);
});
