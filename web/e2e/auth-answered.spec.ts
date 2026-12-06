// [需確認] 回覆後的樣子與決策卡說明列（舊版與新版共跑）
import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { test } from './server';

const PROJECT = '預設專案';

test('回覆過的 [需確認] 顯示已回覆與選了哪一項', async ({ page, server }) => {
  const s = await setup(server);
  const asked = await call(server, s.ai, '/api/messages', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    text: '[需確認] 今天要上線嗎？\n選項：\nA. 上線\nB. 先不上線',
    recipientIds: [s.meId],
    replyFrom: [s.meId],
  });
  await openApp(page, server, '/p/main/messages');
  const msg = page.locator(`#msg-${asked.messageId}`);
  await msg.locator('[data-q-opt="A"]').click();
  await msg.locator('[data-q-send]').click();
  await expect(msg.locator('.auth-row.answered')).toContainText('已回覆');
  await expect(msg.locator('.ans-pick')).toContainText('上線');
  await expect(msg.locator('[data-q-send]')).toHaveCount(0);
});

test('講到等我決定的決策卡：只能留言，送出的是決策意見', async ({ page, server }) => {
  const s = await setup(server);
  const card = await call(server, s.ai, '/api/cards', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    type: '決策',
    title: '要不要上線',
    question: '要現在上線嗎？',
    options: ['上線', '先不要'],
    deciderId: s.meId,
  });
  const asked = await call(server, s.ai, '/api/messages', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    text: `[需確認] 請看 ${card.cardId}`,
    recipientIds: [s.meId],
  });
  await openApp(page, server, '/p/main/messages');
  const msg = page.locator(`#msg-${asked.messageId}`);
  await expect(msg.locator('.auth-row.quick')).toContainText('決策卡');
  await expect(msg.locator('[data-q-send]')).toBeDisabled();
  await msg.locator('textarea').fill('先看看風險');
  await msg.locator('[data-q-send]').click();
  await expect
    .poll(async () => {
      const list = await call(server, s.token, '/api/messages?limit=20');
      return (list.items as { replyToMessageId?: string; text: string }[]).find(
        m => m.replyToMessageId === asked.messageId,
      )?.text;
    })
    .toBe(`[回覆] ${card.cardId}（決策意見）：先看看風險`);
});
