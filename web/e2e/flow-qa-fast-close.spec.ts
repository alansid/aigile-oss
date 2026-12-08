// 收件整理「哪裡不對」送出後應立即關窗並提示送出，不等待背景清單重抓（API 失敗才留在視窗顯示錯誤）
import path from 'node:path';
import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { react, test } from './server';

const PROJECT = '預設專案';

test('flow-qa fix modal closes immediately on API success even when refetch is slow', async ({
  page,
  server,
}) => {
  test.skip(!react, 'React only');
  const s = await setup(server);
  const P = encodeURIComponent(PROJECT);
  await call(server, s.token, `/api/projects/${P}/flow-v2`, 'PUT', { on: true });
  const wf = await call(server, s.token, `/api/projects/${P}/workflow`);
  await call(server, s.token, `/api/projects/${P}/workflow`, 'PUT', {
    mode: 'configured',
    baseRevision: wf.revision,
    repositories: [],
    flows: [
      {
        id: 'f1',
        name: 'f1',
        cardTypes: [],
        isDefault: true,
        emergency: false,
        steps: [
          {
            id: 's0',
            name: '收件',
            scope: 'card',
            completion: 'manual',
            dependsOn: [],
            skipWhen: 'never',
            when: 'always',
            conditions: { before: [], pass: [] },
            approval: { required: false, count: 1, allowAuthor: false, eligibleIds: [] },
            version: 2,
            action: 'custom',
            assignee: { kind: 'person', id: s.aiId },
            actions: [
              {
                id: 'a1',
                type: 'intake',
                who: [{ kind: 'person', id: s.aiId }],
                confirm: [{ kind: 'person', id: s.meId }],
                mode: 'any',
              },
            ],
          },
        ],
      },
    ],
  });
  const card = await call(server, s.ai, '/api/cards', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    title: '報價單加幣別',
    ownerId: s.aiId,
    status: '待處理',
  });
  await call(server, s.ai, `/api/cards/${card.cardId}/steps/s0/qa`, 'POST', {
    actionId: 'a1',
    op: 'draft',
    text: '客戶要在報價單加上幣別欄位',
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page, server, '/p/main/messages', 'zh');
  const note = page
    .locator('[data-testid="msg-item"], .msg')
    .filter({ hasText: '客戶要在報價單加上幣別欄位' })
    .first();
  await note.locator('a[data-flow-qa]').click();
  await expect(page.locator('.modal').filter({ hasText: '客戶要在報價單加上幣別欄位' })).toBeVisible();

  await page.locator('[data-qa="fix"]').click();
  await expect(page.getByTestId('reason-input')).toBeVisible();

  // 先測試 API 失敗時留在視窗並顯示錯誤
  let failOnce = true;
  await page.route('**/api/flow-qa/*/fix', async route => {
    if (failOnce) {
      failOnce = false;
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: '模擬送出失敗' }),
      });
      return;
    }
    await route.continue();
  });

  await page.getByTestId('reason-input').fill('請補上幣別明細');
  if (process.env.SHOT_DIR) {
    await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'flow-qa-fix-before.png') });
  }
  await page.getByTestId('reason-submit').click();
  await expect(page.locator('[role="alert"]').filter({ hasText: 'HTTP 500' })).toBeVisible();
  await expect(page.getByTestId('reason-input')).toBeVisible();

  // 卡住背景重抓（flow-todo / team/status），送出成功後仍應立即關窗
  let releaseRefetch!: () => void;
  const refetchGate = new Promise<void>(resolve => {
    releaseRefetch = resolve;
  });
  await page.route('**/api/flow-qa', async route => {
    if (route.request().method() === 'GET') {
      await refetchGate;
    }
    await route.continue();
  });

  try {
    await page.getByTestId('reason-submit').click();
    await expect(page.locator('.modal')).toHaveCount(0, { timeout: 1500 });
    await expect(page.locator('.toast, [role="status"]').filter({ hasText: '送出了' })).toBeVisible({
      timeout: 1500,
    });
    if (process.env.SHOT_DIR) {
      await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'flow-qa-fix-after.png') });
    }
  } finally {
    releaseRefetch();
  }
});
