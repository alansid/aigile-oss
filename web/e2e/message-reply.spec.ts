// 回覆引用、載入失敗重新載入、亂碼提示
import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { react, test } from './server';

const PROJECT = '預設專案';

test('回覆顯示引用並能跳到原訊息、亂碼擋下、訊息沒載到可重新載入', async ({ page, server }) => {
  const s = await setup(server);
  const first = await call(server, s.token, '/api/messages', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    text: '原始的那一則訊息',
  });
  await call(server, s.ai, '/api/messages', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    text: '收到了',
    replyToMessageId: first.messageId,
  });
  await openApp(page, server, '/p/main/messages');
  // 舊版把回覆收在原訊息底下，不放引用
  if (react) {
    const quote = page.locator(`#messages [data-jump="${first.messageId}"]`).first();
    await expect(quote).toContainText('原始的那一則訊息');
    await quote.click();
    await expect(page.locator(`#msg-${first.messageId}`)).toHaveClass(/flash/);
  }

  const input = page.locator('#input');
  await input.fill('壞掉的字\uFFFD');
  await input.press('Enter');
  await expect(page.locator('#composer-error')).toContainText('訊息含亂碼字元');
  await expect(input).toHaveValue('壞掉的字\uFFFD');
  await input.fill('');

  let fail = true;
  await page.route(/\/api\/messages\?/, route =>
    fail ? route.fulfill({ status: 500, json: { error: { message: '暫時壞掉' } } }) : route.continue(),
  );
  await page.reload();
  const reload = page.locator('[data-msg-reload]').first();
  await expect(reload).toBeVisible({ timeout: 20000 });
  fail = false;
  if (!react) return; // 舊版的重新載入是整頁重整
  await reload.click();
  await expect(page.locator('#messages')).toContainText('原始的那一則訊息');
});

test('跳到很早的訊息：顯示前後文，可回到最新', async ({ page, server }) => {
  test.skip(!react, '舊版由舊測試涵蓋');
  const s = await setup(server);
  const ids: string[] = [];
  for (let i = 0; i < 130; i++) {
    const m = await call(server, s.token, '/api/messages', 'POST', {
      requestId: requestId(),
      project: PROJECT,
      text: `第 ${i} 則`,
    });
    ids.push(m.messageId);
  }
  await openApp(page, server, `/p/main/messages#msg-${ids[3]}`);
  await expect(page.locator('.ctx-bar')).toContainText('前後的訊息');
  await expect(page.locator(`#msg-${ids[3]}`)).toContainText('第 3 則');
  await expect(page.locator(`#msg-${ids[4]}`)).toContainText('第 4 則');
  await page.locator('#ctx-latest').click();
  await expect(page.locator(`#msg-${ids[129]}`)).toContainText('第 129 則');
});

test('逾時沒讀的指派在訊息上標示、成員清單的 @ 帶進輸入框', async ({ page, server }) => {
  test.skip(!react, '舊版由舊測試涵蓋');
  const s = await setup(server);
  const sent = await call(server, s.token, '/api/messages', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    text: '@程式助手 幫我看',
  });
  await page.route(/\/api\/team-status/, async route => {
    const response = await route.fetch();
    const body = await response.json();
    body.unanswered = [
      {
        participantId: s.aiId,
        messageId: sent.messageId,
        name: '程式助手',
        since: new Date(0).toISOString(),
      },
    ];
    await route.fulfill({ response, json: body });
  });
  await openApp(page, server, '/p/main/messages');
  await expect(page.locator(`#msg-${sent.messageId} .tag.unanswered`)).toContainText('程式助手');
  await page.getByRole('button', { name: '誰在線上' }).click();
  await page.locator(`[data-mention="${s.aiId}"]`).click();
  await expect(page.locator('#input')).toHaveValue('@程式助手 ');
});
