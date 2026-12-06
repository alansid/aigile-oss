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

  if (!react) return; // 舊版的時間篩選在「篩選」列裡，由舊測試涵蓋
  await page
    .getByRole('combobox', { name: '時間' })
    .or(page.getByRole('button', { name: '時間' }))
    .first()
    .click();
  await page.getByRole('option', { name: '自訂日期' }).click();
  await page.locator('[data-flt-m-to]').fill('2020-01-01');
  await expect(page.locator('#messages')).not.toContainText('幫我看');
  await page.locator('[data-flt-m-to]').fill('');
  await expect(page.locator('#messages')).toContainText('幫我看');
});
