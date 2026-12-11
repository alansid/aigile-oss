// 要你回覆：內文裡的卡號是連結，點了開卡、不離開「要你處理」；只掛一張卡的訊息右邊是「開 卡號 ›」
import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { test, type Server } from './server';

async function seed(server: Server) {
  const s = await setup(server);
  const card = await call(server, s.ai, '/api/cards', 'POST', {
    requestId: requestId(),
    project: '預設專案',
    title: '要被點開的卡',
    ownerId: s.aiId,
    status: '進行中',
  });
  await call(server, s.ai, '/api/messages', 'POST', {
    requestId: requestId(),
    project: '預設專案',
    text: `[完成] ${card.cardId} 做完了，請看`,
    cardId: card.cardId,
    recipientIds: [s.meId],
    replyFrom: [s.meId],
  });
  return card;
}

test('通知預覽的卡號可以點，點了開卡、不展開預覽', async ({ page, server }) => {
  const card = await seed(server);
  await openApp(page, server, '/p/main/inbox');
  await page.locator('[data-response-item^="message:"] .attention-question').click();
  const preview = page.locator('[data-ask-pv]');
  await expect(preview).toHaveAttribute('aria-expanded', 'false');
  await preview.locator(`[data-cap="${card.cardId}"]`).click();
  await expect(page.locator('#card-drawer')).toBeVisible();
  await expect(preview).toHaveAttribute('aria-expanded', 'false');
});

test('按緊湊列的卡片來源標籤直接開卡', async ({ page, server }) => {
  const card = await seed(server);
  await openApp(page, server, '/p/main/inbox');
  await page
    .locator('[data-response-item^="message:"] .attention-source')
    .filter({ hasText: card.cardId })
    .click();
  await expect(page.locator('#card-drawer')).toBeVisible();
});

test('卡上時間軸的回覆裡提到的卡號是連結', async ({ page, server }) => {
  const s = await setup(server);
  const mk = async (title: string) =>
    call(server, s.ai, '/api/cards', 'POST', {
      requestId: requestId(),
      project: '預設專案',
      title,
      ownerId: s.aiId,
      status: '進行中',
    });
  const a = await mk('甲卡');
  const b = await mk('乙卡');
  await call(server, s.ai, '/api/messages', 'POST', {
    requestId: requestId(),
    project: '預設專案',
    text: `[進度] 這張要等 ${b.cardId} 先好`,
    cardId: a.cardId,
  });
  await openApp(page, server, '/p/main/work');
  await page.locator(`[data-card="${a.cardId}"]:visible`).first().click();
  const link = page.locator(`#card-drawer .tl-card-b [data-cap="${b.cardId}"]`);
  await expect(link).toBeVisible({ timeout: 10_000 });
});
