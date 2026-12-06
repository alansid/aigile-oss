// 首頁與側欄「要你處理」件數（舊版 public/ 與新版 dist/ 共跑）
import { expect } from '@playwright/test';
import { call, openApp, requestId, reviewCard, setup } from './board-helpers';
import { test } from './server';

test('側欄只有「要你處理」放總數，各專案是自己的件數；總覽清單同一個來源', async ({ page, server }) => {
  const s = await setup(server, ['預設專案', '第二專案']);
  await reviewCard(server, s, '預設專案', '等驗收 1');
  await reviewCard(server, s, '預設專案', '等驗收 2');
  await reviewCard(server, s, '第二專案', '等驗收 3');
  await openApp(page, server);
  const side = page.locator('nav.hub-side');
  await expect(side.locator('[data-hub-todo-open] .hs-n')).toHaveText('3');
  await expect(side.locator('[data-proj="hub"] .hs-n')).toHaveCount(0);
  await expect(side.locator('[data-proj="預設專案"] .hs-n')).toHaveText('2');
  await expect(side.locator('[data-proj="第二專案"] .hs-n')).toHaveText('1');

  await call(server, s.ai, '/api/messages', 'POST', {
    requestId: requestId(),
    project: '預設專案',
    text: '這個要你回答一下',
    recipientIds: [s.meId],
  });
  await page.reload();
  await expect(side.locator('[data-hub-todo-open] .hs-n')).toHaveText('4');
  await expect(page).toHaveTitle(/^\(4\) /);

  await page.locator('[data-hub-choice="tab"][data-value="needs"]').click();
  await expect(page.locator('.hub-needs .ht-row')).toHaveCount(3);
  await expect(page.locator('[data-accept-project]')).toHaveCount(2);
  await expect(page.locator('.hub-needs [data-hub-todo^="n:"]')).toContainText('這個要你回答一下');

  await page.locator('[data-hub-choice="group"][data-value="project"]').click();
  await expect(page.locator('.hub-needs .group-title')).toHaveCount(2);
});

test('加星號寫到帳號；我負責的卡分組，點卡片開抽屜', async ({ page, server }) => {
  const s = await setup(server);
  const card = await call(server, s.token, '/api/cards', 'POST', {
    requestId: requestId(),
    project: '預設專案',
    title: '我自己負責的卡',
    ownerId: s.meId,
    status: '進行中',
  });
  await openApp(page, server);
  const star = page.locator('[data-project-star="預設專案"]');
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await call(server, s.token, '/api/projects')).items[0].starred).toBe(true);

  await page.locator('[data-hub-choice="tab"][data-value="mine"]').click();
  const row = page.locator(`.hub-row[data-project-card="${card.cardId}"]`);
  await expect(row).toContainText('我自己負責的卡');
  await row.click();
  await expect(page).toHaveURL(new RegExp(`/work#card/${card.cardId}$`));
});

test('新手上路可收合與關掉，記在帳號上', async ({ page, server }) => {
  const s = await setup(server);
  const onboard = async () => (await call(server, s.token, '/api/me')).onboard;
  await openApp(page, server);
  // 預設收成一行
  await expect(page.locator('.ob.collapsed')).toBeVisible();
  await expect(page.locator('.ob .ob-item')).toHaveCount(0);
  await page.locator('[data-ob-toggle]').click();
  await expect(page.locator('.ob .ob-item')).toHaveCount(3);
  await expect.poll(async () => (await onboard()).collapsed).toBe(false);
  await page.locator('[data-ob-dismiss]').click();
  await expect(page.locator('.ob')).toHaveCount(0);
  await expect.poll(async () => (await onboard()).show).toBe(false);
});

test('英文介面與沒有待辦的空狀態', async ({ page, server }) => {
  await setup(server);
  await openApp(page, server, '/', 'en');
  await expect(page.locator('[data-hub-choice="tab"][data-value="needs"]')).toContainText('All clear');
  await page.locator('[data-hub-choice="tab"][data-value="needs"]').click();
  await expect(page.locator('.hub-needs .hub-empty')).toContainText('Nothing needs you right now.');
  await expect(page.locator('.hub-panel.hub-side')).toContainText('My projects');
  await expect(page.locator('nav.hub-side [data-hub-todo-open]')).toContainText('Needs you');
});
