import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { test } from './server';

test('dropping a file in the message composer adds an attachment', async ({ page, server }) => {
  await setup(server);
  await openApp(page, server, '/p/main/messages');
  const data = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['hello'], 'drop-test.txt', { type: 'text/plain' }));
    return transfer;
  });
  const composer = page.getByTestId('msg-composer');
  await composer.dispatchEvent('dragover', { dataTransfer: data });
  await composer.dispatchEvent('drop', { dataTransfer: data });
  await expect(composer).toContainText('drop-test.txt');
});

test('dropping a file in the message list adds it to the composer', async ({ page, server }) => {
  await setup(server);
  await openApp(page, server, '/p/main/messages');
  const data = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['hello'], 'list-drop.txt', { type: 'text/plain' }));
    return transfer;
  });
  const list = page.locator('#messages');
  await list.dispatchEvent('dragover', { dataTransfer: data });
  await list.dispatchEvent('drop', { dataTransfer: data });
  await expect(page.getByTestId('msg-composer')).toContainText('list-drop.txt');
});

test('dropping a file in the card composer adds an attachment', async ({ page, server }) => {
  const s = await setup(server);
  const card = await call(server, s.ai, '/api/cards', 'POST', {
    requestId: requestId(),
    project: '預設專案',
    title: '拖放附件測試',
    ownerId: s.aiId,
    status: '進行中',
  });
  await openApp(page, server, '/p/main/work');
  await page.locator(`[data-card="${card.cardId}"]`).first().click();
  await page.locator('#card-drawer .dcompose-open').click();
  const composer = page.locator('#card-drawer .dcompose .att-box');
  const data = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['hello'], 'card-drop.txt', { type: 'text/plain' }));
    return transfer;
  });
  await composer.dispatchEvent('dragover', { dataTransfer: data });
  await composer.dispatchEvent('drop', { dataTransfer: data });
  await expect(composer).toContainText('card-drop.txt');
});
