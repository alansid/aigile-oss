// 訊息串的卡號膠囊、時間篩選、打 @ 的成員選單
import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { react, test } from './server';

const PROJECT = '預設專案';

test('內文卡號是膠囊、打 @ 選人送出會通知、時間篩選', async ({ page, server }) => {
  const s = await setup(server);
  const card = await call(server, s.token, '/api/cards', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    type: '工作',
    title: '膠囊卡',
    ownerId: s.aiId,
    next: '做',
  });
  await call(server, s.token, '/api/messages', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    text: `順便看一下 ${card.cardId} 的進度`,
  });
  await openApp(page, server, '/p/main/messages');
  await expect(page.locator(`#messages .cap[data-cap="${card.cardId}"]`).first()).toBeVisible();

  const input = page.locator('#input');
  await input.click();
  await input.pressSequentially('@程式');
  const list = page.locator(react ? '.at-list' : '#mention-list');
  await expect(list.locator('li[role="option"]').filter({ hasText: '程式助手' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(input).toHaveValue('@程式助手 ');
  await input.pressSequentially('幫我看');
  const sent = page.waitForResponse(
    r => r.url().endsWith('/api/messages') && r.request().method() === 'POST',
  );
  await page.keyboard.press('Enter');
  const message = await (await sent).json();
  expect(message.recipients.map((r: { participantId: string }) => r.participantId)).toContain(s.aiId);

  const filter = page.getByRole('button', { name: /篩選.*▾/ });
  await filter.click();
  const drawer = page.locator('#msg-flt-drawer');
  await expect(drawer).toBeVisible();
  if (react) {
    await drawer.getByRole('button', { name: '時間' }).click();
    await page.getByRole('option', { name: '自訂日期' }).click();
    await drawer.locator('[data-flt-m-from]').click();
    const pop = page.getByTestId('date-picker-popover');
    await expect(pop).toBeVisible();
    // 選昨天並填結束時間 23:59，驗證可讀標籤「結束時間」與範圍過濾掉今天的訊息
    const yesterday = new Date(Date.now() - 86_400_000);
    const ymd = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
    const yBtn = pop.locator(`button[data-ymd="${ymd}"]`);
    if ((await yBtn.count()) === 0) await pop.getByRole('button', { name: '上個月' }).click();
    await yBtn.click();
    await yBtn.click();
    await pop.getByLabel('結束時間').fill('23:59');
    await pop.locator('[data-dp-done]').click();
  } else {
    await drawer.locator('[data-flt-time-btn]').click();
    await page.getByRole('menuitem', { name: '自訂日期…' }).click();
    await page.getByLabel('開始日期').fill('2020/01/01');
    await page.getByLabel('結束日期').fill('2020/01/01');
    await page.getByRole('button', { name: '套用', exact: true }).click();
  }
  await expect(page.locator('#messages')).not.toContainText('幫我看');

  if (react) {
    await drawer.locator('.dp-clear-x').click();
  } else {
    await drawer.locator('[data-flt-time-btn]').click();
    await page.locator('[data-tm-val=""]').click();
  }
  await expect(page.locator('#messages')).toContainText('幫我看');
});
