import { expect } from '@playwright/test';
import { call, requestId } from './board-helpers';
import { tokenLogin } from './settings-helpers';
import { react, test } from './server';

test('administrators without a project role can manage it without appearing in its roster', async ({
  page,
  server,
}) => {
  test.setTimeout(60_000);
  const admin = await server.post('/api/join', { name: '林志明', role: 'Sponsor' });
  const member = await server.post('/api/join', { name: '陳建宏', role: 'BA' });
  const other = await server.post('/api/join', { name: '王大明', role: 'UX' });
  const adminId = admin.participant.participantId;
  const main = '預設專案';
  await tokenLogin(page, server, admin.token, '/p/main/messages');
  await expect(page.locator('#role-banner')).toBeHidden();
  await page.locator('.topbar .av-btn:visible').click();
  const profile = page.locator('#av-menu .av-head:visible');
  await expect(profile).toContainText('管理員');
  await expect(profile).not.toContainText('Sponsor');

  const { id: project, slug } = await call(server, admin.token, '/api/projects', 'POST', { name: 'Testing' });
  const memberId = member.participant.participantId;
  const otherId = other.participant.participantId;
  await call(server, admin.token, '/api/members/matrix', 'PUT', {
    changes: [
      { id: memberId, projects: [main, project] },
      { id: otherId, projects: [project] },
    ],
  });
  await call(server, admin.token, `/api/participants/${memberId}/project-roles`, 'PUT', {
    roles: { [project]: 'BA' },
  });
  await call(server, admin.token, `/api/participants/${adminId}/project-roles`, 'PUT', {
    roles: { [main]: 'PO' },
  });
  const { items } = await call(server, admin.token, '/api/projects');
  expect(items.find((item: { id: string }) => item.id === project).memberCount).toBe(2);
  for (const endpoint of ['/api/participants', '/api/team-status']) {
    const result = await call(server, member.token, endpoint + '?project=' + encodeURIComponent(project));
    expect(
      (result.members ?? result.items).map((item: { participantId: string }) => item.participantId),
    ).not.toContain(adminId);
  }
  const pending = async () =>
    (await call(server, admin.token, '/api/notifications?status=pending')).items.length;
  const count = await pending();
  for (const [id, expected] of [
    [project, count],
    [main, count + 1],
  ]) {
    await call(server, member.token, '/api/messages', 'POST', {
      project: id,
      requestId: requestId(),
      audience: 'all',
      text: '[通知] 專案成員測試',
    });
    expect(await pending()).toBe(expected);
  }
  await page.goto(server.url + '/members');
  await page.locator(`[data-pm-proj="${project}"]`).click();
  await expect(page.locator('.pm-dtitle')).toContainText('2 人');
  await expect(page.locator('.pm-admin-note')).toContainText('管理員 林志明 可以看所有專案');
  await expect(page.locator('.pm-table .c-name').filter({ hasText: '林志明' })).toHaveCount(0);
  await page.locator(`[data-pm-proj="${main}"]`).click();
  await expect(page.locator('.pm-table .c-name').filter({ hasText: '林志明' })).toBeVisible();
  await expect(page.locator('.pm-admin-note')).toHaveCount(0);

  const { cardId } = await call(server, member.token, '/api/cards', 'POST', {
    requestId: requestId(),
    project,
    title: '測試交接對象',
    ownerId: memberId,
  });
  const path = '/p/' + encodeURIComponent(slug || project);
  await tokenLogin(page, server, member.token, path + '/messages');
  const mention = page.getByRole('button', { name: /提及成員/ });
  await mention.click();
  const mentions = page.locator('[role=listbox]:visible');
  await expect(mentions).toContainText('王大明');
  await expect(mentions).not.toContainText('林志明');
  await page.goto(server.url + path + '/work');
  await page.locator(`[data-card="${cardId}"]:visible`).click();
  if (react) {
    await page.locator('#card-drawer [data-act=compose-open]').click();
    await page.locator('#card-drawer [data-cmode=handover]').click();
  } else {
    await page.locator('#card-drawer').getByRole('button', { name: /^交接/ }).first().click();
  }
  const options = page.locator('#card-drawer [data-ho-to] option');
  await expect(options.filter({ hasText: '王大明' })).toHaveCount(1);
  await expect(options.filter({ hasText: '林志明' })).toHaveCount(0);
});
