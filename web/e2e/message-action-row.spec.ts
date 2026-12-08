// PLAT-694：訊息底部按鈕固定列（左：回覆、建卡；右：訊息操作選單）於各型訊息皆常駐可見且不重疊
import path from 'node:path';
import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { react, test } from './server';

const PROJECT = '預設專案';

test('PLAT-694：一般、交接、附件、需確認訊息底部按鈕列常駐不重疊與深淺／中英驗證', async ({
  page,
  server,
}) => {
  test.skip(!react, 'PLAT-694 只改開源版 React');
  const s = await setup(server);
  const po = await call(server, '', '/api/join', 'POST', { name: 'claude-PO', role: 'PO' });
  await call(server, s.token, `/api/participants/${po.participant.participantId}/projects`, 'PUT', {
    projects: [PROJECT],
  });
  await call(server, s.token, '/api/cards', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    title: '測試關聯卡片',
  });

  // 上傳小圖與一般檔案作為附件訊息用（須由發文者本人上傳）
  const upImg = await fetch(
    `${server.url}/api/files?${new URLSearchParams({ name: 'preview.png', declared: 'true', project: PROJECT, post: 'false' })}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${s.ai}` },
      body: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]),
    },
  );
  expect(upImg.status).toBeLessThan(300);
  const imgFile = (await upImg.json()) as { file: { fileId: string } };

  const upDoc = await fetch(
    `${server.url}/api/files?${new URLSearchParams({ name: 'spec.txt', declared: 'true', project: PROJECT, post: 'false' })}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${s.ai}` },
      body: 'spec body',
    },
  );
  expect(upDoc.status).toBeLessThan(300);
  const txtFile = (await upDoc.json()) as { file: { fileId: string } };

  const plain = await call(server, s.ai, '/api/messages', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    text: '一般進度說明：目前頁面版面已更新。',
  });
  const handover = await call(server, s.ai, '/api/messages', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    text: '[交接] 請接手確認 MAIN-1 驗收結果。',
    recipientIds: [s.meId],
  });
  const attached = await call(server, s.ai, '/api/messages', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    text: '附上設計截圖與規格檔案供參考。',
    fileIds: [imgFile.file.fileId, txtFile.file.fileId],
  });
  const confirm = await call(server, s.ai, '/api/messages', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    text: '[需確認] 這版訊息操作列要先採用哪個方案？\n選項：\nA. 常駐底部雙側對齊（建議）\nB. 收合到更多按鈕\nC. 暫緩調整',
    recipientIds: [s.meId],
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page, server, `/p/${encodeURIComponent(PROJECT)}/messages`);

  await expect(page.locator('.cg-reply')).toHaveCount(0);

  const ids = [plain.messageId, handover.messageId, attached.messageId, confirm.messageId];
  for (const id of ids) {
    const card = page.locator(`#msg-${id}`);
    await expect(card).toBeVisible();
    const foot = card.locator('.msg-foot');
    const replyBtn = foot.locator('.reply-btn', { hasText: '回覆' });
    const cardBtn = foot.locator('.reply-btn.newcard', { hasText: '建卡' });
    const actionBtn = foot.locator('[data-message-permission]');

    // 不需滑過即可見、完全不透明且同一列左右分布
    await expect(replyBtn).toBeVisible();
    await expect(cardBtn).toBeVisible();
    await expect(actionBtn).toBeVisible();
    for (const loc of [replyBtn, cardBtn, actionBtn]) {
      const opacity = await loc.evaluate(el => getComputedStyle(el).opacity);
      expect(opacity).toBe('1');
    }

    const rBox = await replyBtn.boundingBox();
    const cBox = await cardBtn.boundingBox();
    const aBox = await actionBtn.boundingBox();
    expect(rBox && cBox && aBox).toBeTruthy();
    expect(rBox!.x + rBox!.width).toBeLessThan(cBox!.x + 2);
    expect(cBox!.x + cBox!.width).toBeLessThan(aBox!.x);
    expect(Math.abs(rBox!.y - aBox!.y)).toBeLessThan(12);
  }

  // 附件與需確認選項區必須在底部操作列上方，不可重疊
  const attCard = page.locator(`#msg-${attached.messageId}`);
  const attFootBox = await attCard.locator('.msg-foot').boundingBox();
  const dlBox = await attCard.locator('a[download]').first().boundingBox();
  expect(attFootBox && dlBox).toBeTruthy();
  expect(attFootBox!.y).toBeGreaterThanOrEqual(dlBox!.y + dlBox!.height - 1);

  const confirmCard = page.locator(`#msg-${confirm.messageId}`);
  const confirmAuthBox = await confirmCard.locator('.auth-box').boundingBox();
  const confirmFootBox = await confirmCard.locator('.msg-foot').boundingBox();
  expect(confirmAuthBox && confirmFootBox).toBeTruthy();
  expect(confirmFootBox!.y).toBeGreaterThanOrEqual(confirmAuthBox!.y + confirmAuthBox!.height - 1);

  // 鍵盤 Tab 可焦點到達三顆按鈕，點開選單顯示「刪除訊息」，Escape 可關閉並回焦
  const plainCard = page.locator(`#msg-${plain.messageId}`);
  const plainReply = plainCard.locator('.msg-foot .reply-btn').first();
  await plainReply.focus();
  await expect(plainReply).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(plainCard.locator('.msg-foot .reply-btn.newcard')).toBeFocused();
  await page.keyboard.press('Tab');
  const plainPerm = plainCard.locator('.msg-foot [data-message-permission]');
  await expect(plainPerm).toBeFocused();

  await plainPerm.click();
  const menu = plainCard.locator('.msg-actions-menu');
  await expect(menu).toBeVisible();
  await expect(menu.locator(`[data-message-recovery="${plain.messageId}"]`)).toContainText('刪除訊息');

  if (process.env.SHOT_DIR) {
    await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'plat694-light-zh.png'), fullPage: true });
  }

  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(plainPerm).toBeFocused();

  // 切換深色模式 + 英文語系驗證文字與選單位置（後加的 addInitScript 會蓋過 openApp 預設的 'zh'）
  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'en'));
  await page.reload();
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));

  const darkConfirm = page.locator(`#msg-${confirm.messageId}`);
  await darkConfirm.scrollIntoViewIfNeeded();
  await expect(darkConfirm.locator('.msg-foot .reply-btn', { hasText: 'Reply' })).toBeVisible();
  await expect(darkConfirm.locator('.msg-foot .reply-btn.newcard', { hasText: 'Card' })).toBeVisible();
  const darkPerm = darkConfirm.locator('.msg-foot [data-message-permission]');
  await expect(darkPerm).toContainText('Message actions');
  await darkPerm.click();
  await expect(darkConfirm.locator(`[data-message-recovery="${confirm.messageId}"]`)).toContainText(
    'Delete message',
  );

  if (process.env.SHOT_DIR) {
    await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'plat694-dark-en.png'), fullPage: true });
  }
});
