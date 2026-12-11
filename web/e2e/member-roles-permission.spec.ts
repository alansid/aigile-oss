// 原 scripts/member-intro-ui-test.js 的權限部分：一般成員只能看別人的介紹、負責人改角色後本人收到通知
// 自己存介紹與採用 AI 建議在 settings-migrated.spec.ts
import { expect } from '@playwright/test';
import { test } from './server';
import { ok, request, tokenLogin } from './settings-helpers';

test('一般成員改不了別人的介紹與角色；負責人改了角色，本人收到通知', async ({ page, server }) => {
  const join = (name: string, role: string) => ok(server, null, '/api/join', 'POST', { name, role });
  const admin = await join('DemoAdmin', 'PO');
  const reader = await join('DemoReader', 'QA');
  const lead = await join('DemoLead', 'PO');
  const id = (p: { participant: { participantId: string } }) => p.participant.participantId;
  const project = '預設專案';
  await ok(server, admin.token, '/api/members/matrix', 'PUT', {
    changes: [
      { id: id(reader), projects: [project] },
      { id: id(lead), projects: [project] },
    ],
  });
  await ok(server, admin.token, '/api/members/matrix', 'PUT', {
    changes: [{ id: id(lead), leaderOf: [project] }],
  });
  await ok(server, admin.token, `/api/participants/${id(admin)}/project-roles`, 'PUT', {
    roles: { [project]: 'PO' },
  });

  // 一般成員：別人的介紹打得開、沒有儲存鈕；直接打 API 也擋
  await tokenLogin(page, server, reader.token, '/p/main/team');
  const row = page.locator(`.project-member[data-tm-id="${id(admin)}"]`);
  await row.locator('summary').click();
  await row.locator('[data-intro-open]').click();
  const intro = page.locator('[data-member-intro]:visible');
  await expect(intro).toBeVisible();
  await expect(intro.locator('[data-save], textarea')).toHaveCount(0);
  const denied = await request(server, reader.token, `/api/participants/${id(admin)}/intro`, 'PATCH', {
    edits: [{ field: 'skills', value: 'unauthorized' }],
  });
  expect(denied.status).toBe(403);
  await page.goto(`${server.url}/p/main/settings/roles`);
  const panel = page.locator('[data-role-list]');
  await expect(panel).toContainText('DemoLead');
  await expect(panel.getByRole('button', { name: '編輯' })).toHaveCount(0);

  // 專案負責人：改得了，紀錄寫是誰改的
  await tokenLogin(page, server, lead.token, '/p/main/settings/roles');
  const target = panel.locator('.intro-member').filter({ hasText: 'DemoReader' });
  await target.getByRole('button', { name: '編輯' }).click();
  await target.locator('textarea').fill('核對版本說明');
  await target.getByRole('button', { name: '儲存' }).click();
  await expect(target.locator('[data-role-history]')).toContainText('DemoLead');

  // 本人從通知視窗打開成員與角色
  await tokenLogin(page, server, reader.token, '/p/main/inbox');
  await page.getByRole('button', { name: /^通知 \d+/ }).click();
  const notice = page.locator('[data-role-project]');
  await expect(notice).toContainText('DemoLead 改了你在');
  await expect(notice).toContainText('核對版本說明');
  await notice.click();
  await expect(page.locator('[data-role-list]')).toContainText('核對版本說明');
});
