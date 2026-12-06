// 訊息裡的「看程式變更」（舊版與新版共跑）
import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { test } from './server';

test('送審訊息有「看程式變更」，點了打開比較視窗或說明還沒有紀錄', async ({ page, server }) => {
  const s = await setup(server);
  const card = await call(server, s.ai, '/api/cards', 'POST', {
    requestId: requestId(),
    project: '預設專案',
    type: '工作',
    title: '要審查的卡',
  });
  const sent = await call(server, s.ai, '/api/messages', 'POST', {
    requestId: requestId(),
    project: '預設專案',
    text: `[通知] 請你審查 ${card.cardId}`,
    recipientIds: [s.meId],
  });
  await openApp(page, server, '/p/main/messages');
  const link = page.locator(`#msg-${sent.messageId}`).getByRole('button', { name: /看程式變更/ });
  await expect(link).toBeVisible();
  await link.click();
  await expect(page.getByText(/還沒有送審紀錄|程式變更/).last()).toBeVisible();
});
