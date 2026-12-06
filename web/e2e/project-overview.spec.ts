// 專案首頁（舊版 public/ 與新版 dist/ 共跑）。頁面部分轉自 project-overview-test；數字一律跟伺服器的 card-stats 對
import { expect } from '@playwright/test';
import { call, openApp, requestId, setup, sql } from './board-helpers';
import { test, type Server } from './server';

const PROJECT = '預設專案';
type Setup = Awaited<ReturnType<typeof setup>>;

async function card(server: Server, s: Setup, title: string, set: Record<string, string | null>) {
  const created = await call(server, s.token, '/api/cards', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    title,
    ownerId: s.aiId,
  });
  for (const [field, value] of Object.entries(set))
    sql(server, `UPDATE cards SET ${field} = ? WHERE title = ?`, value, title);
  return created.cardId as string;
}

test('七天的數字、圖、團隊、最近完成；開卡與看團隊', async ({ page, server }) => {
  const s = await setup(server);
  const now = new Date().toISOString();
  const done = await card(server, s, '今天做完', { status: '已完成', done_by: s.aiId, done_at: now });
  const blocked = await card(server, s, '卡住的', { status: '受阻', blocker: '等人' });

  await openApp(page, server, '/p/main/overview');
  await expect(page.locator('.overview-chart > div')).toHaveCount(7);
  await expect(page.locator('.overview-chart > div').last().locator('b')).toHaveText('1');
  await expect(page.locator('.overview-chart > div').first().locator('i')).toHaveClass('zero');
  await expect(page.locator('.overview-stats strong')).toHaveText(['2', '1', '1', '1']);
  const stats = page.locator('.overview-stats > div');
  await expect(stats.nth(2)).toContainText('其中 1 張做完還沒驗收');
  await expect(stats.nth(3)).toContainText(blocked);
  await expect(page.locator('.project-page [data-nav="team"]')).toContainText('看團隊');

  await page.locator('.project-page [data-nav="team"]').click();
  await expect(page).toHaveURL(/\/p\/main\/team$/);
  await expect(page.locator('.project-team')).toBeVisible();

  await page.goto(`${server.url}/p/main/overview`);
  await page.locator(`.project-page [data-project-card="${done}"]`).click();
  await expect(page).toHaveURL(/\/p\/main\/work/);
  await expect(page.locator('#card-drawer')).toContainText('今天做完');
});

test('英文空狀態', async ({ page, server }) => {
  await setup(server);
  await openApp(page, server, '/p/main/overview', 'en');
  const view = page.locator('.project-page');
  await expect(view).toContainText('Last 7 days');
  await expect(view.locator('h2')).toContainText('Default project');
  await expect(view).toContainText('No cards completed in the last 7 days.');
  await expect(view.locator('.overview-chart > div')).toHaveCount(7);
});
