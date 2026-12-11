import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { test } from './server';

test('a decision waiting on AI stays out of the project inbox on mobile', async ({ page, server }) => {
  const project = '預設專案';
  const { token, ai, meId } = await setup(server, [project, '第二專案']);
  const create = (name: string, title: string) =>
    call<{ cardId: string; version: number }>(server, ai, '/api/cards', 'POST', {
      requestId: requestId(),
      project: name,
      type: '決策',
      title,
      question: '要繼續嗎？',
      deciderId: meId,
    });
  const pending = await create(project, '本專案待決策');
  const other = await create('第二專案', '第二專案待決策');
  const returned = await create(project, '等 AI 補充的決策');
  await call(server, token, `/api/cards/${returned.cardId}/decide`, 'POST', {
    result: '要求補充',
    note: '請補影響範圍',
    version: returned.version,
  });

  await page.setViewportSize({ width: 375, height: 812 });
  await openApp(page, server, '/p/main/inbox');
  await expect(page.locator(`[data-response-item="decision:${pending.cardId}"]`)).toBeVisible();
  await expect(page.locator(`[data-response-item="decision:${other.cardId}"]`)).toHaveCount(0);
  await expect(page.locator(`[data-response-item="decision:${returned.cardId}"]`)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});

test('blocking a work card focuses the reason and saves it to the server', async ({ page, server }) => {
  const { token, ai, aiId } = await setup(server);
  const { cardId } = await call<{ cardId: string }>(server, ai, '/api/cards', 'POST', {
    requestId: requestId(),
    project: '預設專案',
    title: '受阻原因測試',
    ownerId: aiId,
    status: '進行中',
  });
  await openApp(page, server, '/p/main/work');
  await page.locator(`[data-card="${cardId}"]:visible`).click();
  const drawer = page.locator('#card-drawer');
  await drawer.locator('.st-menu').click();
  await drawer.locator('[data-act="set-st"][data-st="受阻"]').click();
  const reason = drawer.locator('#card-edit [name="blocker"]');
  await expect(reason).toBeFocused();
  await reason.fill('等外部金流開通');
  await reason.evaluate(el => (el as HTMLInputElement).form?.requestSubmit());
  await expect(reason).toHaveCount(0);
  await expect
    .poll(() =>
      call<{ status: string; blocker: string }>(server, token, `/api/cards/${cardId}`).then(
        ({ status, blocker }) => ({ status, blocker }),
      ),
    )
    .toEqual({ status: '受阻', blocker: '等外部金流開通' });
});
