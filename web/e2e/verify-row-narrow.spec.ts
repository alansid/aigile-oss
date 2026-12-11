import { expect } from '@playwright/test';
import { openApp, reviewCard, setup } from './board-helpers';
import { test } from './server';

for (const lang of ['zh', 'en']) {
  test(`review actions stay inside the inbox row at 390px (${lang})`, async ({ page, server }) => {
    const session = await setup(server);
    const { cardId } = await reviewCard(server, session, '預設專案', '活動頁手機版排版');
    await page.setViewportSize({ width: 390, height: 844 });
    await openApp(page, server, '/p/main/inbox', lang);
    const row = page.locator(`[data-response-item="verification:${cardId}"]`);
    await expect(row).toBeVisible();
    if (lang === 'en') await expect(row).toContainText('Send back');
    const actions = row.locator('.attention-actions button:visible');
    await expect.poll(() => actions.count()).toBeGreaterThanOrEqual(3);
    const bounds = await row.boundingBox();
    expect(bounds).not.toBeNull();
    const tops = [];
    for (const action of await actions.all()) {
      const box = await action.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(bounds!.x - 1);
      expect(box!.x + box!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width + 1);
      tops.push(box!.y);
    }
    if (lang === 'zh') expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(20);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(
      1,
    );
  });
}
