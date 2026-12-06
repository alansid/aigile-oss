// 唯讀專案：看得到提示、看不到新增卡片（舊版與新版共跑）
import { expect } from '@playwright/test';
import { call, requestId, setup } from './board-helpers';
import { admin, passwordLogin, test } from './server';

test('唯讀成員在專案裡看到提示、看不到新增卡片', async ({ page, server }) => {
  const s = await setup(server);
  const card = await call(server, s.token, '/api/cards', 'POST', {
    project: '預設專案',
    type: '工作',
    title: '唯讀檢查卡',
    ownerId: s.aiId,
    next: '看',
    requestId: requestId(),
  });
  const joined = await call(server, '', '/api/join', 'POST', {
    name: '唯讀成員',
    role: 'BA',
    username: 'read.only',
    password: admin.password,
    passwordAgain: admin.password,
  });
  const id = joined.participant.participantId;
  await call(server, s.token, `/api/participants/${id}/projects`, 'PUT', { projects: ['預設專案'] });
  await call(server, s.token, '/api/members/matrix', 'PUT', {
    changes: [{ id, readOnlyIn: ['預設專案'] }],
  });
  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'zh'));
  await page.goto(server.url);
  await passwordLogin(page, 'read.only', admin.password);
  await expect(page.locator('#app')).toBeVisible();
  await page.goto(server.url + '/p/main/work');
  await expect(page.locator('#ro-note')).toContainText('唯讀');
  await expect(page.locator('#card-new')).toBeHidden();
  // 開卡片再關掉後仍然是唯讀
  await page.goto(server.url + '/p/main/work');
  await page.locator(`[data-card="${card.cardId}"]`).first().click();
  await expect(page.locator('#card-drawer')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#card-drawer')).toBeHidden();
  await expect(page.locator('#card-new')).toBeHidden();
});
