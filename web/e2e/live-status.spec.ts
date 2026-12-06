import { expect } from '@playwright/test';
import { call, openApp, requestId } from './board-helpers';
import { tokenLogin } from './settings-helpers';
import { test } from './server';

for (const live of [true, false]) {
  test.describe(live ? 'SSE' : 'polling fallback', () => {
    test.use({ env: { LIVE: live ? '1' : '0' } });

    test('delivers new messages without reloading', async ({ page, server }) => {
      const owner = await server.createAdmin();
      const member = await server.post('/api/join', { name: 'LiveReader' });
      const snapshot = await call<{ mode: string }>(server, owner, '/api/admin/realtime');
      expect(snapshot.mode).toBe(live ? 'sse' : 'polling');
      const connected = live
        ? page.waitForResponse(response => new URL(response.url()).pathname === '/api/live' && response.ok())
        : undefined;
      await tokenLogin(page, server, member.token, '/cross/messages');
      await expect(page.getByTestId('app')).toBeVisible();
      await connected;
      const title = 'Incoming realtime QA message';
      const { messageId } = await call<{ messageId: string }>(server, owner, '/api/messages', 'POST', {
        project: 'all',
        text: title,
        requestId: requestId(),
      });
      await expect(page.locator(`#msg-${messageId}`)).toContainText(title, {
        timeout: live ? 5_000 : 22_000,
      });
    });
  });
}

test('administrator realtime status follows an actual server event and fits narrow screens', async ({
  page,
  server,
}) => {
  const owner = await server.createAdmin();
  const member = await server.post('/api/join', { name: 'RealtimeMember' });
  const connection = page.waitForResponse(
    response => new URL(response.url()).pathname === '/api/live' && response.ok(),
  );
  await openApp(page, server, '/admin/system');
  await connection;
  const card = page.locator('.adm-rt-card');
  await expect(card).toContainText('SSE');
  const { lastEventAt: old } = await call<{ lastEventAt: string | null }>(
    server,
    owner,
    '/api/admin/realtime',
  );
  await call(server, owner, '/api/messages', 'POST', {
    project: '預設專案',
    text: 'Trigger a realtime event',
    requestId: requestId(),
  });
  await expect
    .poll(
      async () =>
        (await call<{ lastEventAt: string | null }>(server, owner, '/api/admin/realtime')).lastEventAt,
    )
    .not.toBe(old);
  await expect(card).toContainText(/\d{2}:\d{2}\s*[（(]/);
  await expect(card).toContainText(/輪詢間隔|Polling interval/);
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(card).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  const denied = await fetch(server.url + '/api/admin/realtime', {
    headers: { Authorization: `Bearer ${member.token}` },
  });
  expect(denied.status).toBe(403);
  await tokenLogin(page, server, member.token, '/admin/system');
  await expect(page.getByTestId('app')).toBeVisible();
  await expect(card).toHaveCount(0);
});
