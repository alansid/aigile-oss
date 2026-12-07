import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { react, test } from './server';

const project = '預設專案';

for (const result of ['done', 'dropped'] as const) {
  test(`direct workflow closure updates the card, board and inbox (${result})`, async ({ page, server }) => {
    test.skip(!react, 'React workflow intervention');
    const s = await setup(server);
    const settings = `/api/projects/${encodeURIComponent(project)}`;
    const { revision } = await call(server, s.token, settings + '/workflow');
    await call(server, s.token, settings + '/workflow', 'PUT', {
      mode: 'configured',
      baseRevision: revision,
      repositories: [],
      flows: [
        {
          id: 'close-fixture',
          name: 'Close fixture',
          isDefault: true,
          emergency: false,
          cardTypes: [],
          steps: [
            {
              id: 'approval',
              name: 'Sign-off',
              dependsOn: [],
              action: 'custom',
              scope: 'card',
              version: 2,
              completion: 'manual',
              skipWhen: 'never',
              assignee: { kind: 'person', id: s.aiId },
              approval: { required: false, count: 1, allowAuthor: true, eligibleIds: [] },
              conditions: {
                pass: [{ id: 'signoff', type: 'approve', who: [{ kind: 'person', id: s.meId }] }],
              },
            },
          ],
        },
      ],
    });
    await call(server, s.token, settings + '/flow-v2', 'PUT', { on: true });
    const { cardId } = await call(server, s.ai, '/api/cards', 'POST', {
      project,
      title: 'Close me',
      requestId: requestId(),
      ownerId: s.aiId,
      status: '進行中',
    });
    const path = `/api/cards/${cardId}`;
    await call(server, s.ai, path + '/steps', 'POST', { stepId: 'approval', status: 'done' });
    await openApp(page, server, '/p/main/inbox', 'en');
    const entry = page.locator(`[data-flow-card="${cardId}"]`);
    await entry.click();
    const flowSection = page.getByTestId('card-flow-section');
    await flowSection.locator('[data-act="flow-head-more"]').click();
    await page.locator('[data-act="flow-close"]').click();
    const dialog = page.getByRole('dialog', { name: 'Close now' });
    const reason = 'Closing this fixture';
    await dialog.locator('textarea').fill(reason);
    if (result === 'dropped') {
      await dialog.getByRole('button', { name: /outcome|結案結果/i }).click();
      await page.locator('[role=option][data-value=dropped]').click();
    }
    const submit = dialog.locator('button[type=submit]');
    if (result === 'done') {
      await page.route(
        '**' + path + '/flow-jump',
        route =>
          route.fulfill({
            status: 404,
            json: { error: { code: 'NOT_FOUND', message: 'Route not found' } },
          }),
        { times: 1 },
      );
      await submit.click();
      await expect(dialog.getByRole('alert')).toContainText('Refresh and try again');
      await expect(dialog.locator('textarea')).toHaveValue(reason);
    }
    const response = page.waitForResponse(
      r => r.url().endsWith(path + '/flow-jump') && r.request().method() === 'POST',
    );
    await submit.click();
    expect((await response).ok()).toBe(true);
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('[data-flow-hand-closed]')).toContainText(reason);
    await expect(entry).toHaveCount(0);
    const card = await call(server, s.token, path);
    expect(card.workflow.flowV2.closedByHand).toMatchObject({ result, reason });
    expect(card.status).toBe('已完成');
    await page.getByTestId('card-drawer-close').click();
    await page.goto(server.url + '/p/main/work');
    await page.locator('[data-view="B"]:visible').click();
    await expect(page.locator(`.bcol[data-col="已完成"] .ctile[data-card="${cardId}"]`)).toBeVisible();
  });
}
