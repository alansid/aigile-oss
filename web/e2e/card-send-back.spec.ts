// 卡片輸入區「退回」分頁：原因必填、貼截圖，退回後附件存成卡片附件（舊版 public/ 與新版 dist/ 共跑）
import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { test } from './server';

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('退回分頁：附件格、原因必填、送出後狀態與附件都在伺服器', async ({ page, server }) => {
  test.setTimeout(90_000);
  const s = await setup(server);
  const card = await call(server, s.ai, '/api/cards', 'POST', {
    requestId: requestId(),
    project: '預設專案',
    title: '退回附圖',
    ownerId: s.aiId,
    status: '進行中',
  });
  await call(server, s.ai, `/api/cards/${card.cardId}/handover`, 'POST', {
    toId: s.meId,
    progress: '做好了',
    nextStep: '請驗收',
  });
  await openApp(page, server, '/p/main/work');
  await page.locator(`[data-card="${card.cardId}"]`).first().click();
  await page.locator('#card-drawer .dcompose-open').click();
  await page.locator('#card-drawer [data-cmode="back"]').click();
  const reason = page.locator(`.dcompose [data-cdraft="r:${card.cardId}"]`);
  const go = page.locator('.dcompose [data-act="back-go"]');
  await expect(go).toHaveText('退回給 程式助手');
  await expect(page.locator(`.dcompose [data-att-pick="r:${card.cardId}"]`)).toBeVisible();
  await go.click();
  await expect(page.locator('.dcompose')).toContainText('請寫退回原因');

  await reason.evaluate((el, b64) => {
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const data = new DataTransfer();
    data.items.add(new File([bytes], 'image.png', { type: 'image/png' }));
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, PNG);
  await expect(page.locator(`[data-att-grid="r:${card.cardId}"] .up-cell`)).toHaveCount(1);
  await reason.fill('少了匯出欄位');
  await go.click();

  const detail = () => call(server, s.token, `/api/cards/${card.cardId}`);
  await expect.poll(async () => (await detail()).attachments?.length ?? 0).toBe(1);
  const after = await detail();
  expect(after.status).toBe('進行中');
  expect(after.owner.participantId).toBe(s.aiId);
  expect(after.attachments[0].name).toMatch(/^截圖-/);
  const messages = (await call(server, s.token, '/api/messages?limit=20')).items as { text: string }[];
  expect(messages.some(m => m.text.startsWith('[退回]') && m.text.includes('少了匯出欄位'))).toBe(true);
});
