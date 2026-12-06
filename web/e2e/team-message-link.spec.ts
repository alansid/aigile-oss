import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { test } from './server';

test('team activity opens its source message', async ({ page, server }) => {
  const { ai } = await setup(server);
  const title = '團隊訊息連結測試';
  const { messageId } = await call<{ messageId: string }>(server, ai, '/api/messages', 'POST', {
    requestId: requestId(),
    project: '預設專案',
    text: '[進度] ' + title,
  });
  await openApp(page, server, '/p/main/team');
  const link = page.locator(`[data-team-message="${messageId}"]`);
  await expect(link).toContainText(title);
  await link.locator('xpath=ancestor::details[1]/summary').click();
  await link.click();
  await expect(page).toHaveURL(/\/p\/main\/messages(?:#.*)?$/);
  await expect(page.locator(`#msg-${messageId}`)).toContainText(title);
});
