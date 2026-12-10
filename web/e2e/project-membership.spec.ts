// 原 scripts/project-membership-ui-test.js（已刪）：公開專案清單、改可見度、加成員、調成唯讀、唯讀介面
import { expect, type Page } from '@playwright/test';
import { react, test, type Server } from './server';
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

test('工作區名冊顯示 AI 的所屬人類與啟用狀態；唯讀成員的看板沒有新增卡片', async ({ page, server }) => {
  const join = (name: string) => ok(server, null, '/api/join', 'POST', { name });
  const admin = await join('名冊主管');
  const member = await join('工作成員');
  const project = await ok(server, admin.token, '/api/projects', 'POST', {
    name: '可見度驗收',
    slug: 'membership-check',
    visibility: 'open',
  });
  const ai = await ok(server, admin.token, '/api/my-ais', 'POST', {
    name: '名冊測試助手',
    roleKey: 'PG',
    role: '程式開發',
    projects: [project.id],
    duties: '驗收',
    style: '驗收',
    autonomy: '驗收',
    mustConfirm: '驗收',
    handoff: '驗收',
  });
  const memberId: string = member.participant.participantId;
  const base = `/api/projects/${encodeURIComponent(project.id)}`;
  await ok(server, admin.token, `${base}/members`, 'POST', { participantIds: [memberId], role: 'viewer' });
  const aiId: string = (await ok(server, ai.token, '/api/me')).participantId;

  await tokenLogin(
    page,
    server,
    admin.token,
    react ? '/admin/roster' : '/p/membership-check/settings/basics',
  );
  if (react) {
    await expect(
      page.locator(`[data-ws-roster-person="${memberId}"] [data-rank="workspaceRole"]`),
    ).toHaveCount(1);
    await page.locator('[data-adm="members"]').click();
    await page.locator('[data-pm-view="byMember"]').click();
    await page.locator(`[data-pm-mem="${aiId}"]`).click();
    await expect(page.locator('.pm-detail')).toContainText('名冊主管');
  } else {
    await page.evaluate(() => (document.querySelector('[data-open="members"]') as HTMLElement).click());
    await page.locator('[data-open-roster]').click();
    const aiRow = page.locator(`[data-person="${aiId}"]`);
    await expect(aiRow).toContainText('名冊主管');
    await expect(aiRow.locator('[data-person-status]')).toContainText('已啟用');
    await expect(page.locator(`[data-person="${memberId}"] [data-rank=workspaceRole]`)).toHaveCount(1);
  }

  await tokenLogin(page, server, member.token, '/p/membership-check/work');
  await expect(page.locator('#work-body')).toBeVisible();
  await expect(page.locator('#card-new:visible, [data-tb-card-new]:visible')).toHaveCount(0);
});
