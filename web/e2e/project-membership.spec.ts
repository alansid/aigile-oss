// 原 scripts/project-membership-ui-test.js：公開專案清單、改可見度、加成員、調成唯讀、唯讀介面
// 沒搬（舊測試保留）：工作區名冊的 AI 所屬人類與啟用狀態；唯讀者看板沒有「新增卡片」（React 看板還看得到）
import { expect, type Page } from '@playwright/test';
import { test, type Server } from './server';
import { ok, tokenLogin } from './settings-helpers';

async function joinList(page: Page, server: Server, token: string) {
  await tokenLogin(page, server, token, '/hub');
  await page.locator('[data-join-open]').first().click();
  const list = page.locator('.jl');
  await expect(list).toContainText('對照公開專案');
  return list;
}

test('專案成員與可見度：改私人、加成員、調成唯讀，唯讀者與非成員看到的內容', async ({ page, server }) => {
  const join = (name: string) => ok(server, null, '/api/join', 'POST', { name });
  const admin = (await join('名冊主管')).token;
  const member = await join('工作成員');
  const visitor = (await join('未加入者')).token;
  const memberId: string = member.participant.participantId;
  const project = await ok(server, admin, '/api/projects', 'POST', {
    name: '可見度驗收',
    slug: 'membership-check',
    visibility: 'open',
  });
  await ok(server, admin, '/api/projects', 'POST', { name: '對照公開專案', visibility: 'open' });
  const base = `/api/projects/${encodeURIComponent(project.id)}`;
  const settings = '/p/membership-check/settings/basics';
  const visibility = async () =>
    (await ok(server, admin, '/api/projects')).items.find((p: { id: string }) => p.id === project.id)
      .visibility;
  const roleOf = async () =>
    (await ok(server, admin, `${base}/members`)).members.find(
      (m: { participantId: string }) => m.participantId === memberId,
    )?.role;

  await expect(await joinList(page, server, visitor)).toContainText('可見度驗收');

  await tokenLogin(page, server, admin, settings);
  await page.locator('[data-project-access]').click();
  const select = page.locator('[data-visibility]');
  await expect(select).toHaveValue('open');
  await select.selectOption('private');
  await expect.poll(visibility).toBe('private');

  await page.locator('[data-add-members] select[name="people"]').selectOption(memberId);
  await page.locator('[data-add-members] button').click();
  const row = page.locator(`[data-member-id="${memberId}"]`);
  await expect(row.locator('[data-member-role]')).toHaveValue('member');
  expect(await roleOf()).toBe('member');
  await row.locator('[data-member-role]').selectOption('viewer');
  await page.locator('.confirm-root [data-ok]').click();
  await expect.poll(roleOf).toBe('viewer');

  await tokenLogin(page, server, member.token, settings);
  await page.locator('[data-project-access]').click();
  await expect(page.locator('[data-visibility]')).toBeDisabled();
  await expect(page.locator('[data-add-members], [data-remove-member], [data-member-role]')).toHaveCount(0);
  await expect(await joinList(page, server, visitor)).not.toContainText('可見度驗收');
});
