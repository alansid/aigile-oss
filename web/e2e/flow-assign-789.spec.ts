// PLAT-789：網頁端管理員改派步驟負責人（帶候選名單、必填原因、擋下時顯示清楚原因）
import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { react, test } from './server';

const PROJECT = '預設專案';

test('flow step reassign modal: admin reassigns PG and sees clear error when blocked', async ({
  page,
  server,
}) => {
  test.skip(!react, 'React 卡片流程區');
  const s = await setup(server);
  const P = encodeURIComponent(PROJECT);

  const ai1 = (await call(server, s.token, '/api/my-ais', 'POST', {
    name: 'PG一號',
    projects: [PROJECT],
    roleKey: 'PG',
    role: 'PG',
    duties: 'd',
    style: 's',
    autonomy: 'a',
    mustConfirm: 'm',
    handoff: 'h',
  })) as { participantId: string; token: string };
  const ai2 = (await call(server, s.token, '/api/my-ais', 'POST', {
    name: 'PG二號',
    projects: [PROJECT],
    roleKey: 'PG',
    role: 'PG',
    duties: 'd',
    style: 's',
    autonomy: 'a',
    mustConfirm: 'm',
    handoff: 'h',
  })) as { participantId: string; token: string };
  await call(server, ai1.token, '/api/me');
  await call(server, ai2.token, '/api/me');

  await call(server, s.token, `/api/projects/${P}/flow-v2`, 'PUT', { on: true });
  const wf = await call(server, s.token, `/api/projects/${P}/workflow`);
  await call(server, s.token, `/api/projects/${P}/workflow`, 'PUT', {
    mode: 'configured',
    baseRevision: wf.revision,
    repositories: [],
    flows: [
      {
        id: 'f789',
        name: 'f789',
        cardTypes: [],
        isDefault: true,
        emergency: false,
        steps: [
          {
            id: 'dev',
            name: '開發',
            scope: 'card',
            completion: 'manual',
            dependsOn: [],
            skipWhen: 'never',
            when: 'always',
            conditions: { before: [], pass: [] },
            approval: { required: false, count: 1, allowAuthor: false, eligibleIds: [] },
            version: 2,
            action: 'develop',
            assignee: { kind: 'role', id: 'PG' },
          },
        ],
      },
    ],
  });

  const card = (await call(server, s.token, '/api/cards', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    title: '789 改派測試',
    ownerId: ai1.participantId,
    status: '進行中',
  })) as { cardId: string };

  await openApp(page, server, `/p/main/work#card/${encodeURIComponent(card.cardId)}`, 'zh');
  const box = page.locator('[data-flow-stepbox="dev"]');
  await expect(box).toBeVisible({ timeout: 15000 });
  await expect(box).toContainText('PG一號');

  // 打開更多選單 → 改派
  await box.locator('[data-act="flow-step-more"]').click();
  await page.locator('[data-act="flow-step-assign"]').click();

  const modal = page.locator('.modal');
  await expect(modal).toBeVisible();
  await expect(modal).toContainText('目前負責：PG一號');
  // 預設選到另一位候選人 PG二號
  await expect(modal.locator('.ui-sel-btn')).toContainText('PG二號');

  // 空白原因被擋並清楚顯示錯誤
  await modal.locator('input').fill('   ');
  await modal.getByRole('button', { name: '確定' }).click();
  await expect(modal.locator('[role="alert"].error')).toContainText('請填寫改派原因');

  // 填寫原因後送出成功改派給 PG二號
  await modal.locator('input').fill('轉給另一位 PG 處理');
  await modal.getByRole('button', { name: '確定' }).click();
  await expect(modal).toHaveCount(0);
  await expect(box).toContainText('PG二號');
});
