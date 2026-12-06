// 上線後問題 #3 與 #4：訊息下方三顆按鈕統一灰色與滑過樣式、內文 @提及淺／深色模式及附件／交接訊息皆上色
import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { test } from './server';

const PROJECT = '預設專案';

test('上線後問題 #3 #4：訊息操作鈕統一灰色與滑過樣式、內文 @提及上色', async ({ page, server }) => {
  const s = await setup(server);
  const po = await call(server, null, '/api/join', 'POST', { name: 'claude-PO', role: 'PO' });
  await call(server, s.token, `/api/participants/${po.participant.participantId}/projects`, 'PUT', {
    projects: [PROJECT],
  });

  const plain = await call(server, s.token, '/api/messages', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    text: '請 @claude-PO 和 @所有人 看一下這則訊息',
    recipientIds: [po.participant.participantId],
  });
  const handover = await call(server, s.token, '/api/messages', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    text: '[交接] 請 @claude-PO 接手處理這個問題',
    recipientIds: [po.participant.participantId],
  });

  // 上傳小附件並發一則含附件的 @提及訊息
  const uploadRes = await fetch(
    `${server.url}/api/files?${new URLSearchParams({ name: 'shot.png', declared: 'true', project: PROJECT, post: 'false' })}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${s.token}` },
      body: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]),
    },
  );
  expect(uploadRes.status).toBeLessThan(300);
  const uploaded = (await uploadRes.json()) as { file: { fileId: string } };
  const attached = await call(server, s.token, '/api/messages', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    text: '附上截圖給 @claude-PO 參考',
    fileIds: [uploaded.file.fileId],
    recipientIds: [po.participant.participantId],
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page, server, `/p/${encodeURIComponent(PROJECT)}/messages`);

  // #4 淺色模式下，一般、交接與含附件訊息的 @提及皆有 .mention 與 #1d4ed8 藍色粗體
  for (const id of [plain.messageId, handover.messageId, attached.messageId]) {
    const msg = page.locator(`#msg-${id}`);
    await expect(msg).toBeVisible();
    const mentions = msg.locator('.msg-text .mention');
    await expect(mentions.first()).toHaveText('@claude-PO');
    const style = await mentions
      .first()
      .evaluate(el => ({ color: getComputedStyle(el).color, weight: getComputedStyle(el).fontWeight }));
    expect(style.color).toBe('rgb(29, 78, 216)');
    expect(Number(style.weight)).toBeGreaterThanOrEqual(600);
  }
  await expect(page.locator(`#msg-${plain.messageId} .msg-text .mention`).nth(1)).toHaveText('@所有人');

  // 深色模式下，.mention 改用 #93b4ff
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  const darkColor = await page
    .locator(`#msg-${plain.messageId} .msg-text .mention`)
    .first()
    .evaluate(el => getComputedStyle(el).color);
  expect(darkColor).toBe('rgb(147, 180, 255)');
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));

  // #3 訊息下方三顆按鈕（回覆、＋ 建卡、訊息操作）同為灰色，滑過時樣式一致
  const msg = page.locator(`#msg-${plain.messageId}`);
  await msg.hover();
  const replyBtn = msg.locator('.msg-foot .reply-btn', { hasText: '回覆' });
  const cardBtn = msg.locator('.msg-foot .reply-btn.newcard');
  const permBtn = msg.locator('.msg-foot [data-message-permission]');
  await expect(permBtn).toBeVisible();

  const colorsBefore = await Promise.all([
    replyBtn.evaluate(el => getComputedStyle(el).color),
    cardBtn.evaluate(el => getComputedStyle(el).color),
    permBtn.evaluate(el => getComputedStyle(el).color),
  ]);
  expect(colorsBefore[2]).toBe(colorsBefore[0]);
  expect(colorsBefore[1]).toBe(colorsBefore[0]);

  await replyBtn.hover();
  const replyHover = await replyBtn.evaluate(el => ({
    color: getComputedStyle(el).color,
    dec: getComputedStyle(el).textDecorationLine,
  }));
  await permBtn.hover();
  const permHover = await permBtn.evaluate(el => ({
    color: getComputedStyle(el).color,
    dec: getComputedStyle(el).textDecorationLine,
  }));
  expect(permHover.color).toBe(replyHover.color);
  expect(permHover.dec).toContain('underline');
  expect(replyHover.dec).toContain('underline');
});
