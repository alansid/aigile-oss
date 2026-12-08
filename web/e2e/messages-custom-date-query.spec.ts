// 訊息頁自訂日期篩選：向伺服器直接依 since／until 取那段時間的訊息（含時分）、Esc 還原焦點、群組內隱藏單則回覆
import { expect } from '@playwright/test';
import { openDb, react, test } from './server';
import { noHScroll, ok, tokenLogin } from './settings-helpers';

test.use({ timezoneId: 'Asia/Taipei' });

test('messages-custom-date-query: 選自訂時間向伺服器查詢、Esc 關抽屜還原焦點與群組隱藏單則回覆', async ({
  page,
  server,
}) => {
  test.skip(!react, '新版訊息篩選查詢只在 React 畫面');
  test.slow();

  const boss = (await ok(server, null, '/api/join', 'POST', { name: '劉昱志', role: 'PO' })) as {
    token: string;
    participant: { participantId: string };
  };
  const project = (
    (await ok(server, boss.token, '/api/projects')) as {
      items: Array<{ id: string; slug?: string }>;
    }
  ).items[0]!;
  const slug = encodeURIComponent(project.slug || project.id);

  const oldMid = (
    (await ok(server, boss.token, '/api/messages', 'POST', {
      requestId: 'req-1206-mid',
      project: project.id,
      text: '[進度] 1206 午後訊息target-1206',
    })) as { messageId: string }
  ).messageId;
  const oldLate = (
    (await ok(server, boss.token, '/api/messages', 'POST', {
      requestId: 'req-1206-late',
      project: project.id,
      text: '[進度] 1206 深夜訊息edge-2330',
    })) as { messageId: string }
  ).messageId;

  for (let i = 0; i < 32; i += 1) {
    await ok(server, boss.token, '/api/messages', 'POST', {
      requestId: `req-now-${i}`,
      project: project.id,
      text: `[進度] 最新批次訊息-${i}`,
    });
  }

  // 把兩則 12/06 的訊息寫回 2026-12-06 台灣時間（含 23:30 邊界），確保初始 30 則只載到最新批次
  const db = openDb(server);
  try {
    db.prepare('UPDATE messages SET created_at = ? WHERE id = ?').run('2026-12-06T08:00:00.000Z', oldMid);
    db.prepare('UPDATE messages SET created_at = ? WHERE id = ?').run('2026-12-06T15:30:00.000Z', oldLate);
  } finally {
    db.close();
  }

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'zh'));
  await tokenLogin(page, server, boss.token, `/p/${slug}/messages`);

  await expect(page.getByText('最新批次訊息-31')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('target-1206')).toHaveCount(0);

  await page.locator('.tb-filter-btn:visible').first().click();
  const drawer = page.locator('#msg-flt-drawer');
  await expect(drawer).toBeVisible();

  const memberBox = await drawer.getByTestId('message-member-filter').boundingBox();
  expect(memberBox && memberBox.width < 320).toBe(true);

  await drawer.getByRole('button', { name: '時間' }).click();
  await page.locator('.ui-sel-opt', { hasText: '自訂日期' }).click();

  const fromInput = drawer.locator('[data-flt-m-from]');
  const toInput = drawer.locator('[data-flt-m-to]');
  await expect(fromInput).toBeVisible();
  await expect(toInput).toBeVisible();

  const fromBox = await fromInput.boundingBox();
  const toBox = await toInput.boundingBox();
  expect(fromBox && toBox && Math.abs(fromBox.y - toBox.y) < 8 && toBox.x > fromBox.x).toBe(true);

  await fromInput.fill('2026-12-06T15:00');
  await toInput.fill('2026-12-06T23:59');

  // 不用點「載入更早」，兩則 12/06（含台灣時間 16:00 與 23:30）直接出現
  await expect(page.getByText('target-1206')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('edge-2330')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#load-older')).toHaveCount(0);

  // 縮小到時分範圍（2026-12-06 23:00～23:59）：只有 23:30 那則出現、16:00 不出現
  await fromInput.fill('2026-12-06T23:00');
  await expect(page.getByText('edge-2330')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('target-1206')).toHaveCount(0);

  // 查沒有訊息的區間顯示明確空狀態
  await fromInput.fill('2026-12-01T00:00');
  await toInput.fill('2026-12-01T23:59');
  await expect(page.locator('#messages .empty')).toContainText('沒有符合篩選條件的訊息');

  // 打開篩選列後按 Escape 應關閉並將焦點還給「篩選」按鈕
  await drawer.locator('[data-msg-view="slim"]').focus();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(page.locator('.tb-filter-btn:visible').first()).toBeFocused();

  // 卡片群組內的訊息不應各自顯示「回覆」，只留群組底部「接著這張卡討論…」
  await page.locator('.tb-filter-btn:visible').first().click();
  await drawer.getByRole('button', { name: '時間' }).click();
  await page.locator('.ui-sel-opt', { hasText: '不限時間' }).click();
  const cardRes = (await ok(server, boss.token, '/api/cards', 'POST', {
    project: project.id,
    title: '群組討論測試卡',
    requestId: 'req-group-card',
  })) as { cardId: string };
  await ok(server, boss.token, '/api/messages', 'POST', {
    requestId: 'req-cg-1',
    project: project.id,
    cardId: cardRes.cardId,
    text: `[進度] ${cardRes.cardId} 群組內第一則`,
  });
  await ok(server, boss.token, '/api/messages', 'POST', {
    requestId: 'req-cg-2',
    project: project.id,
    cardId: cardRes.cardId,
    text: `[進度] ${cardRes.cardId} 群組內第二則`,
  });
  await page.reload();
  const cardGroup = page.locator('section.cgrp').first();
  await expect(cardGroup).toBeVisible({ timeout: 10_000 });
  await expect(cardGroup.locator('.cg-reply')).toHaveCount(0);
  await expect(cardGroup.locator('.msg-foot .reply-btn:not(.newcard)')).toHaveCount(2);

  // 群組內按回覆：顯示「接在 <卡號> 的討論」，送出後掛在同一張卡的群組最後
  await cardGroup.locator('.msg-foot .reply-btn:not(.newcard)').first().click();
  await expect(page.locator(`[data-reply-card="${cardRes.cardId}"]`)).toContainText(
    `接在 ${cardRes.cardId} 的討論`,
  );
  await expect(page.locator('#composer-hint')).toContainText(`掛在 ${cardRes.cardId}`);
  await page.locator('[data-testid="msg-composer"] textarea').fill('群組內統一回覆測試');
  await page.locator('#send').click();
  await expect(cardGroup.locator('.msg').last()).toContainText('群組內統一回覆測試', { timeout: 10_000 });

  expect(await noHScroll(page)).toBe(true);
});
