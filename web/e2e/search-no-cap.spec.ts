// 搜尋沒有「最多 N 筆」：卡片顯示真正總數，按「載入更多」看完全部（舊版與新版共跑，PLAT-705）
import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { test } from './server';

test('搜尋結果顯示總數並可載入更多', async ({ page, server }) => {
  test.slow();
  await page.setViewportSize({ width: 1280, height: 850 });
  const s = await setup(server);
  const project = '預設專案';
  for (let i = 1; i <= 45; i++) {
    await call(server, s.token, '/api/cards', 'POST', {
      project,
      title: `草莓任務 ${i}`,
      type: '工作',
      requestId: requestId(),
    });
  }
  for (let i = 1; i <= 25; i++) {
    await call(server, s.token, '/api/messages', 'POST', {
      project,
      text: `草莓訊息 ${i}`,
      requestId: requestId(),
    });
  }
  await openApp(page, server, '/p/main/work');
  const modal = page.getByRole('dialog', { name: '搜尋' });
  await page.locator('[data-tb-search-toggle]:visible').click();
  const topField = page.locator('.tb-search input[type=search]');
  await topField.fill('草莓');
  await topField.press('Enter');
  const cards = modal.locator('#search-res .sr-sec').nth(0);
  const messages = modal.locator('#search-res .sr-sec').nth(1);
  await expect(cards.locator('h3')).toHaveText('卡片 20 / 45');
  await expect(cards.locator('.sr-row')).toHaveCount(20);
  await cards.locator('[data-sr-more], .sr-more').click();
  await expect(cards.locator('.sr-row')).toHaveCount(40);
  await cards.locator('[data-sr-more], .sr-more').click();
  await expect(cards.locator('.sr-row')).toHaveCount(45);
  await expect(cards.locator('h3')).toHaveText('卡片 45');
  await expect(cards.locator('[data-sr-more], .sr-more')).toHaveCount(0);
  await expect(messages.locator('.sr-row')).toHaveCount(20);
  await messages.locator('[data-sr-more], .sr-more').click();
  await expect(messages.locator('.sr-row')).toHaveCount(25);
  await expect(messages.locator('[data-sr-more], .sr-more')).toHaveCount(0);
});
