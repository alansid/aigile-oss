import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { test } from './server';

for (const lang of ['zh', 'en'] as const) {
  test('site search groups results and highlights matches ' + lang, async ({ page, server }) => {
    await page.setViewportSize({ width: 1280, height: 850 });
    const s = await setup(server);
    const project = '預設專案';
    const query = 'MatchScout';
    await call(server, s.token, '/api/my-ais', 'POST', {
      projects: [project],
      name: query,
      roleKey: 'QA',
      role: 'QA',
      duties: 'x',
      style: 'x',
      autonomy: 'x',
      mustConfirm: 'x',
      handoff: 'x',
    });
    const card = await call(server, s.token, '/api/cards', 'POST', {
      project,
      title: query + ' card',
      type: '工作',
      requestId: requestId(),
    });
    const message = await call(server, s.token, '/api/messages', 'POST', {
      project,
      text: 'Context before the hit. '.repeat(12) + query + ' message',
      requestId: requestId(),
    });
    await openApp(page, server, '/p/main/work', lang);
    const modal = page.getByRole('dialog', { name: lang === 'en' ? 'Search' : '搜尋' });
    const input = modal.getByRole('searchbox');
    await page.locator('[data-tb-search-toggle]:visible').click();
    const topField = page.locator('.tb-search input[type=search]');
    await expect(topField).toBeFocused();
    await expect(modal).toHaveCount(0);
    await topField.fill(query);
    await topField.press('Enter');
    await expect(modal.locator('button[type=submit]')).toHaveCount(0);

    const sections = modal.locator('#search-res .sr-sec');
    const labels = lang === 'en' ? ['Cards', 'Messages', 'Members'] : ['卡片', '訊息', '成員'];
    for (const [index, label] of labels.entries()) {
      const group = sections.nth(index);
      await expect(group.locator('h3')).toHaveText(label + ' 1');
      await expect(group.locator('mark')).toHaveText(query);
    }
    const cardRow = modal.locator('[data-sr-card="' + card.cardId + '"]');
    await expect(cardRow).toContainText(query + ' card');
    await expect(cardRow.locator('.sr-m')).toContainText(
      lang === 'en' ? 'To do · Default project' : '待處理 · 預設專案',
    );
    await expect(modal.locator('[data-sr-msg="' + message.messageId + '"]')).toContainText(
      query + ' message',
    );
    await expect(sections.nth(2)).toContainText(/QA|Quality assurance|品保|品質/i);

    await input.fill('DoesNotExistZebra');
    await input.press('Enter');
    for (const [index, label] of labels.entries()) {
      const group = sections.nth(index);
      await expect(group.locator('h3')).toHaveText(label + ' 0');
      await expect(group).toContainText(lang === 'en' ? 'No matches.' : '沒有符合的。');
    }

    await input.fill(query);
    await input.press('Enter');
    await modal.locator('[data-sr-msg="' + message.messageId + '"]').click();
    await expect(page.locator('#msg-' + message.messageId)).toBeVisible();
    await expect(modal).toHaveCount(0);
  });
}
