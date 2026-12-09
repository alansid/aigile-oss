// 備忘卡：看板拖曳與批次勾選、卡片詳情的結案與封存；結案或封存後離開備忘清單
import { expect, type Page } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { test, type Server } from './server';

const column = (page: Page, key: string) => page.locator(`.bcol[data-board-column="${key}"]`);
const tile = (page: Page, id: string) => page.locator(`.ctile[data-card="${id}"]`);
const row = (page: Page, id: string) => page.locator(`.crows .crow[data-card="${id}"]`);
const chip = (page: Page, value: string) => page.locator(`.wchips [data-filter="${value}"]`);

async function note(server: Server, token: string, title: string) {
  const body = { requestId: requestId(), project: '預設專案', title, type: '人類紀錄' };
  return (await call(server, token, '/api/cards', 'POST', body)).cardId as string;
}
const statusOf = async (server: Server, token: string, id: string) =>
  (await call(server, token, `/api/cards/${id}`)).status as string;

test('備忘拖到已完成、批次封存、詳情結案', async ({ page, server }) => {
  const s = await setup(server);
  const dragged = await note(server, s.token, '拖我結案');
  const batched = await note(server, s.token, '勾我封存');
  const opened = await note(server, s.token, '打開我結案');
  await page.setViewportSize({ width: 1280, height: 860 });
  await openApp(page, server, '/p/main/work');
  await page.locator('[data-view="B"]:visible').click();

  // 拖到不能放的欄：狀態不變
  await tile(page, dragged).dragTo(column(page, '進行中'));
  await expect(page.locator('#toast')).toContainText('備忘只能拖到');
  await tile(page, dragged).dragTo(column(page, '已完成'));
  await expect.poll(() => statusOf(server, s.token, dragged)).toBe('已完成');
  await expect(tile(page, dragged)).toHaveCount(0);

  await page.locator(`[data-board-status-check="${batched}"]`).check();
  const bar = page.locator('.card-status-batch');
  await expect(bar.locator('[data-family-batch]')).toHaveCount(0);
  await bar.locator('summary').click();
  await expect(bar.locator('[data-board-status]')).toHaveCount(2);
  await bar.locator('[data-board-status="已封存"]').click();
  await page.locator('.modal button[type="submit"]').click();
  await expect.poll(() => statusOf(server, s.token, batched)).toBe('已封存');

  await tile(page, opened).click();
  await page.locator('#card-drawer [data-act="note-done"]').click();
  await expect.poll(() => statusOf(server, s.token, opened)).toBe('已完成');
  await expect(page.locator('#card-drawer [data-act="note-done"]')).toHaveCount(0);
  await page.locator('#card-drawer [data-act="note-archive"]').click();
  await expect.poll(() => statusOf(server, s.token, opened)).toBe('已封存');
  await page.getByTestId('card-drawer-close').click();

  await page.locator('[data-view="A"]:visible').click();
  await chip(page, '人類紀錄').click();
  await expect(page.locator('.crows [data-card]')).toHaveCount(0);
  await chip(page, '已封存').click();
  for (const id of [dragged, batched, opened]) await expect(row(page, id)).toBeVisible();
});
