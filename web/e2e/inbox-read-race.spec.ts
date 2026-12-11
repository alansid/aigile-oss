import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { react, test } from './server';

test.use({ env: { LIVE: '0' } });

test('reading a new DM from the conversation clears its inbox notification', async ({ page, server }) => {
  const { token, ai, aiId } = await setup(server);
  await call(server, token, '/api/projects/預設專案/dm', 'PUT', { on: true });
  await openApp(page, server, '/p/main/messages');
  await call(server, ai, '/api/dm', 'POST', { requestId: requestId(), text: '面板先讀的新私訊' });
  const pending = async () =>
    (
      await call<{ items: { dm?: boolean }[] }>(server, token, '/api/notifications?status=pending')
    ).items.filter(item => item.dm).length;
  expect(await pending()).toBe(1);
  await page.locator('[data-dm-toggle]:visible').first().click();
  const panel = page.locator('#dm-panel:visible');
  await panel.locator(`[data-dm-open="${aiId}"]`).click();
  await expect(panel).toContainText('面板先讀的新私訊');
  await expect.poll(pending).toBe(0);
  await page.goto(server.url + '/p/main/inbox');
  await expect(react ? page.getByTestId('inbox-page') : page.locator('#page-work')).toBeVisible();
  await expect(page.locator('.dm-note')).toHaveCount(0);
});

test('two overlapping DM reads remain acknowledged after both responses', async ({ page, server }) => {
  const project = '預設專案';
  const { token, ai, aiId } = await setup(server);
  const second = await call<{ token: string; participantId: string }>(server, token, '/api/my-ais', 'POST', {
    name: '觀察乙',
    projects: [project],
    roleKey: 'PG',
    role: 'PG',
    duties: 'x',
    style: 'x',
    autonomy: 'x',
    mustConfirm: 'x',
    handoff: 'x',
  });
  await call(server, token, `/api/projects/${project}/dm`, 'PUT', { on: true });
  for (const [sender, text] of [
    [ai, '甲的信'],
    [second.token, '乙的信'],
  ]) {
    await call(server, sender, '/api/dm', 'POST', { requestId: requestId(), text });
  }
  await openApp(page, server, '/p/main/inbox');
  if (react) await page.locator('[data-inbox-notices]').click();
  const unread = page.locator('.dm-note');
  await expect(unread).toHaveCount(2);
  const read = (id: string) =>
    unread.filter({ has: page.locator(`[data-dm-open="${id}"]`) }).locator('[data-dm-read]');
  const firstWritten = Promise.withResolvers<void>();
  const releaseFirst = Promise.withResolvers<void>();
  await page.route(
    '**/api/notifications/ack',
    async route => {
      const response = await route.fetch();
      firstWritten.resolve();
      await releaseFirst.promise;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  try {
    await read(aiId).click();
    await firstWritten.promise;
    await read(second.participantId).click();
    await expect
      .poll(
        async () =>
          (
            await call<{ items: { dm?: boolean }[] }>(server, token, '/api/notifications?status=pending')
          ).items.filter(item => item.dm).length,
      )
      .toBe(0);
  } finally {
    releaseFirst.resolve();
  }
  await expect(unread).toHaveCount(0);
  await page.reload();
  await expect(react ? page.getByTestId('inbox-page') : page.locator('#page-work')).toBeVisible();
  await expect(unread).toHaveCount(0);
});

test('a failed DM acknowledgement stays unread and can be retried', async ({ page, server }) => {
  const { token, ai, aiId } = await setup(server);
  await call(server, token, '/api/projects/預設專案/dm', 'PUT', { on: true });
  await call(server, ai, '/api/dm', 'POST', { requestId: requestId(), text: '私訊重試測試' });
  const pending = async () =>
    (
      await call<{ items: { dm?: boolean }[] }>(server, token, '/api/notifications?status=pending')
    ).items.filter(item => item.dm).length;
  await openApp(page, server, '/p/main/inbox');
  if (react) await page.locator('[data-inbox-notices]').click();
  const row = page.locator('.dm-note').filter({ has: page.locator(`[data-dm-open="${aiId}"]`) });
  const acknowledge = row.locator('[data-dm-read]');
  await expect(acknowledge).toBeVisible();

  const ackUrl = '**/api/notifications/ack';
  await page.route(
    ackUrl,
    route => route.fulfill({ status: 503, json: { error: { message: '連線中斷' } } }),
    { times: 1 },
  );
  const failed = page.waitForResponse(response => response.url().endsWith('/api/notifications/ack'));
  await acknowledge.click();
  expect((await failed).status()).toBe(503);
  await expect(acknowledge).toBeVisible();
  expect(await pending()).toBe(1);

  await acknowledge.click();
  await expect(row).toHaveCount(0);
  await expect.poll(pending).toBe(0);
  await page.reload();
  await expect(react ? page.getByTestId('inbox-page') : page.locator('#page-work')).toBeVisible();
  await expect(row).toHaveCount(0);
  await call(server, ai, '/api/dm', 'POST', { requestId: requestId(), text: '已讀後的新私訊' });
  await page.reload();
  if (react) await page.locator('[data-inbox-notices]').click();
  await expect(row).toHaveCount(1);
  await expect.poll(pending).toBe(1);
});

test('an old notifications response cannot resurrect a DM marked read', async ({ page, server }) => {
  const { token, ai } = await setup(server);
  const second = await call<{ token: string }>(server, token, '/api/my-ais', 'POST', {
    name: '觀察乙',
    projects: ['預設專案'],
    roleKey: 'PG',
    role: 'PG',
    duties: 'x',
    style: 'x',
    autonomy: 'x',
    mustConfirm: 'x',
    handoff: 'x',
  });
  await call(server, token, '/api/projects/預設專案/dm', 'PUT', { on: true });
  for (const [sender, text] of [
    [ai, '先讀的私訊'],
    [second.token, '再讀的私訊'],
  ]) {
    await call(server, sender, '/api/dm', 'POST', { requestId: requestId(), text });
  }
  await openApp(page, server, '/p/main/inbox');
  if (react) await page.locator('[data-inbox-notices]').click();
  const rows = page.locator('.dm-note');
  await expect(rows).toHaveCount(2);
  const captured = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const delivered = Promise.withResolvers<void>();
  await page.route(
    '**/api/notifications?*',
    async route => {
      const stale = await route.fetch();
      captured.resolve();
      await release.promise;
      try {
        await route.fulfill({ response: stale });
      } finally {
        delivered.resolve();
      }
    },
    { times: 1 },
  );
  try {
    await rows.first().locator('[data-dm-read]').click();
    // The legacy inbox refreshes its list when the navigation entry is clicked.
    if (!react) await page.locator('[data-nav="inbox"]:visible').first().click();
    await captured.promise;
    await expect(rows).toHaveCount(1);
    await rows.locator('[data-dm-read]').click();
    await expect
      .poll(
        async () =>
          (
            await call<{ items: { dm?: boolean }[] }>(server, token, '/api/notifications?status=pending')
          ).items.filter(item => item.dm).length,
      )
      .toBe(0);
  } finally {
    release.resolve();
  }
  await delivered.promise;
  await expect(rows).toHaveCount(0);
});

test('DM rows group by sender and open the correct conversation from the overview or inbox', async ({
  page,
  server,
}) => {
  const project = '預設專案';
  const { token, ai, aiId } = await setup(server);
  const second = await call<{ token: string; participantId: string }>(server, token, '/api/my-ais', 'POST', {
    name: 'DM-Second',
    projects: [project],
    roleKey: 'PG',
    role: 'PG',
    duties: 'x',
    style: 'x',
    autonomy: 'x',
    mustConfirm: 'x',
    handoff: 'x',
  });
  await call(server, token, `/api/projects/${encodeURIComponent(project)}/dm`, 'PUT', { on: true });
  const send = (auth: string, text: string) =>
    call(server, auth, '/api/dm', 'POST', { text, requestId: requestId() });
  const pending = async () =>
    (
      await call<{ items: { dm?: boolean }[] }>(server, token, '/api/notifications?status=pending')
    ).items.filter(n => n.dm).length;
  for (const text of ['First DM', 'Second DM', 'Grouped latest']) await send(ai, text);
  await send(second.token, 'Unrelated conversation');
  expect(await pending()).toBe(4);
  await openApp(page, server, '/hub');
  await page.locator('[data-hub-choice=tab][data-value=needs]:visible').click();
  const hubRows = page.locator('.hub-needs .ht-row').filter({ hasText: /回你了|replied/ });
  await expect(hubRows).toHaveCount(2);
  const grouped = hubRows.filter({ hasText: /3 則|3 messages/ });
  await expect(grouped).toHaveCount(1);
  if (react) await grouped.click();
  else {
    await page.evaluate(
      ({ aiId, project }) => {
        const button = document.createElement('button');
        button.dataset.dmOpen = aiId;
        button.dataset.dmPj = project;
        document.body.append(button);
        button.click();
        button.remove();
      },
      { aiId, project },
    );
  }
  await expect(page).toHaveURL(/\/p\/main\/messages$/);
  await expect(page.locator('#dm-panel:visible')).toContainText('Grouped latest');
  await expect.poll(pending).toBe(1);

  await page.locator('[data-dm-close]:visible').click();
  await expect(page.locator('#dm-panel:visible')).toHaveCount(0);
  for (const text of ['Return to inbox', 'Another update', 'Latest inbox update']) await send(ai, text);
  await expect.poll(pending).toBe(4);
  await page.goto(server.url + '/p/main/inbox');
  if (react) await page.locator('[data-inbox-notices]').click();
  const rows = page.locator('.dm-note');
  await expect(rows).toHaveCount(2);
  const first = rows.filter({ has: page.locator(`[data-dm-open="${aiId}"]`) });
  await expect(first).toContainText('Latest inbox update');
  await expect(first.locator('[data-dm-read]')).toHaveText(/全部已讀[（(]3[）)]/);
  await expect(first.locator('xpath=ancestor::section').first().locator('.wcount').first()).toHaveText('2');
  await rows
    .filter({ has: page.locator(`[data-dm-open="${second.participantId}"]`) })
    .locator('[data-dm-read]')
    .click();
  await expect(rows).toHaveCount(1);
  await expect.poll(pending).toBe(3);
  await first.locator(`[data-dm-open="${aiId}"]`).click();
  await expect(page.locator('#dm-panel:visible')).toContainText('Latest inbox update');
  await expect(rows).toHaveCount(0);
  await expect.poll(pending).toBe(0);
});
