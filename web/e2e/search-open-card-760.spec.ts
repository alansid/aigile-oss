import { expect } from '@playwright/test';
import { call, openApp, requestId, setup, sql } from './board-helpers';
import { test } from './server';

// PLAT-760：從全站搜尋點卡片（含已封存）、或直接打 #card/ 網址，都要打得開卡片抽屜
async function makeCards(server: Parameters<typeof setup>[0]) {
  const s = await setup(server);
  const project = '預設專案';
  const make = async (title: string) =>
    (
      await call(server, s.token, '/api/cards', 'POST', {
        project,
        title,
        type: '工作',
        requestId: requestId(),
      })
    ).cardId as string;
  const live = await make('OpenScout live');
  const old = await make('OpenScout archived');
  sql(server, "UPDATE cards SET status = '已封存' WHERE title = ?", 'OpenScout archived');
  return { live, old };
}

for (const [label, path] of [
  ['board', '/p/main/work'],
  ['home', '/'],
] as const) {
  test('search result opens card drawer, incl. archived: ' + label, async ({ page, server }) => {
    await page.setViewportSize({ width: 1280, height: 850 });
    const cards = await makeCards(server);
    await openApp(page, server, path);
    for (const [id, title] of [
      [cards.live, 'OpenScout live'],
      [cards.old, 'OpenScout archived'],
    ] as const) {
      await page.locator('[data-tb-search-toggle]:visible').click();
      const modal = page.getByRole('dialog', { name: '搜尋' });
      const input = modal.getByRole('searchbox');
      await input.fill('OpenScout');
      await input.press('Enter');
      await modal.locator('[data-sr-card="' + id + '"]').click();
      const drawer = page.getByTestId('card-drawer');
      await expect(drawer).toBeVisible();
      await expect(drawer).toContainText(title);
      await page.getByTestId('card-drawer-close').click();
      await expect(drawer).toHaveCount(0);
    }
  });
}

test('deep link #card/ opens archived card', async ({ page, server }) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  const cards = await makeCards(server);
  await openApp(page, server, '/p/main/work#card/' + cards.old);
  await expect(page.getByTestId('card-drawer')).toContainText('OpenScout archived');
});
