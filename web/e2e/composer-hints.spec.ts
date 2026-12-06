// 群組輸入框送出前的提示：發到哪、誰要回覆、會叫醒誰、同名要叫誰
import { expect } from '@playwright/test';
import { call, openApp, setup } from './board-helpers';
import { test } from './server';

const PROJECT = '預設專案';

test('誰要回覆可切換、我的所有 AI 說明叫不叫得醒、篩選沒結果', async ({ page, server }) => {
  const s = await setup(server);
  const second = await call(server, s.token, '/api/my-ais', 'POST', {
    projects: [PROJECT],
    roleKey: 'QA',
    role: 'QA',
    name: '測試助手',
    duties: 'x',
    style: 'x',
    autonomy: 'x',
    mustConfirm: 'x',
    handoff: 'x',
  });
  const secondId = second.participantId as string;
  await openApp(page, server, '/p/main/messages');
  await expect(page.locator('#send-to')).toContainText(PROJECT);

  const input = page.locator('#input');
  await input.fill('@我的所有 AI 看一下');
  await expect(page.locator('#mine-row')).toContainText('現在叫不醒 2 隻');

  await input.fill('@程式助手 @測試助手 看一下');
  const chips = page.locator('#ask-row [data-ask-toggle]');
  await expect(chips).toHaveCount(2);
  await expect(chips.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(chips.nth(1)).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#ask-row [data-ask-all]').click();
  await expect(chips.nth(1)).toHaveAttribute('aria-pressed', 'true');
  const sent = page.waitForResponse(
    r => r.url().endsWith('/api/messages') && r.request().method() === 'POST',
  );
  await input.press('Enter');
  const message = await (await sent).json();
  expect(message.recipients.map((r: { participantId: string }) => r.participantId)).toEqual(
    expect.arrayContaining([s.aiId, secondId]),
  );

  await expect(page.locator('#messages')).toContainText('看一下');
  const search = page.locator('#tb-page input.msg-q:visible').first();
  await search.fill('不存在的字串');
  await expect(page.locator('#messages')).not.toContainText('看一下');
  await search.fill('');
  await expect(page.locator('#messages')).toContainText('看一下');
});
