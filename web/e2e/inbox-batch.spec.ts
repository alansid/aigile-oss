import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { test } from './server';

test('mobile batch dismiss acknowledges only the signed-in member after confirmation', async ({
  page,
  server,
}) => {
  const project = '預設專案';
  const { token, ai, meId } = await setup(server);
  const other = await server.post('/api/join', { name: '另一位成員' });
  const otherId = other.participant.participantId as string;
  await call(server, token, `/api/participants/${otherId}/projects`, 'PUT', { projects: [project] });
  for (const [n, to] of [
    [1, meId],
    [2, meId],
    [9, otherId],
  ] as const) {
    await call(server, ai, '/api/messages', 'POST', {
      requestId: requestId(),
      project,
      text: `[完成] 批次測試 MARK${n}`,
      recipientIds: [to],
      replyFrom: [to],
    });
  }
  const pending = (session: string) =>
    call<{ items: unknown[] }>(server, session, '/api/notifications?status=pending').then(
      result => result.items.length,
    );
  const messages = () =>
    call<{ items: unknown[] }>(server, token, '/api/messages?limit=50').then(result => result.items.length);
  const before = await messages();
  expect(await pending(token)).toBe(2);
  expect(await pending(other.token)).toBe(1);

  await page.setViewportSize({ width: 375, height: 812 });
  await openApp(page, server, '/p/main/inbox');
  await page.getByRole('button', { name: '批次處理', exact: true }).click();
  const rows = page.locator('.ask-row-item');
  const dismiss = page.locator('[data-ask-done]');
  await expect(rows).toHaveCount(2);
  await expect(dismiss).toBeDisabled();
  for (const check of await rows.locator('[data-ask-check]').all()) await check.click();
  await expect(dismiss).toHaveText('不用回（2）');
  await dismiss.click();
  const dialog = page.locator('.confirm-root');
  await expect(dialog).toContainText('這 2 則都不用回？');
  await dialog.getByRole('button', { name: '取消' }).click();
  await expect(rows).toHaveCount(2);
  expect(await pending(token)).toBe(2);

  await dismiss.click();
  await dialog.getByRole('button', { name: '不用回', exact: true }).click();
  await expect(rows).toHaveCount(0);
  await expect.poll(() => pending(token)).toBe(0);
  expect(await pending(other.token)).toBe(1);
  expect(await messages()).toBe(before);
});

test('batch resolving confirmations records the outcome for the asking AI', async ({ page, server }) => {
  const { token, ai, meId } = await setup(server);
  const ids: string[] = [];
  for (const n of [1, 2]) {
    const { messageId } = await call<{ messageId: string }>(server, ai, '/api/messages', 'POST', {
      requestId: requestId(),
      project: '預設專案',
      text: `[需確認] 批次決策 ${n}\n選項：\nA. 好\nB. 不好`,
      recipientIds: [meId],
      replyFrom: [meId],
    });
    ids.push(messageId);
  }
  const messages = () => call<{ items: unknown[] }>(server, token, '/api/messages?limit=50');
  const before = (await messages()).items.length;
  await openApp(page, server, '/p/main/inbox');
  await page.getByRole('button', { name: '批次處理', exact: true }).click();
  const checks = page.locator('[data-conf-check]');
  const resolve = page.locator('[data-conf-done]');
  await expect(checks).toHaveCount(2);
  await expect(resolve).toBeDisabled();
  for (const check of await checks.all()) await check.click();
  await resolve.click();
  const dialog = page.locator('.confirm-root');
  await expect(dialog).toContainText('把 2 則 [需確認] 標為已處理？');
  await dialog
    .locator('[data-ok]')
    .or(dialog.getByRole('button', { name: '標為已處理', exact: true }))
    .first()
    .click();
  await expect(checks).toHaveCount(0);
  for (const id of ids) {
    const result = await call<{ resolution: { state: string; by: { participantId: string } } }>(
      server,
      ai,
      `/api/messages/${id}`,
    );
    expect(result.resolution.state).toBe('已處理（未回覆）');
    expect(result.resolution.by.participantId).toBe(meId);
  }
  expect((await messages()).items).toHaveLength(before);
  await page.goto(server.url + '/p/main/messages');
  await expect(page.locator('.tag.resolved')).toHaveCount(2);
  const message = page.locator(`#msg-${ids[0]}`);
  const reopen = message.locator('[data-ans-reopen]');
  await expect(message.locator('.auth-box')).toHaveCount(0);
  await reopen.click();
  const send = message.locator('.auth-box [data-q-send]');
  await expect(send).toBeVisible();
  const reply = '重新開啟後補上答覆';
  await message.locator('.auth-box textarea').first().fill(reply);
  const sent = page.waitForResponse(
    response =>
      new URL(response.url()).pathname === '/api/messages' &&
      response.request().method() === 'POST' &&
      response.ok(),
  );
  await send.click();
  const { messageId } = await (await sent).json();
  const result = await call<{ replyToMessageId: string; text: string }>(
    server,
    ai,
    `/api/messages/${messageId}`,
  );
  expect(result.replyToMessageId).toBe(ids[0]);
  expect(result.text).toContain(reply);
});
