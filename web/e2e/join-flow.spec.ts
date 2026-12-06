import { expect } from '@playwright/test';
import { call, requestId } from './board-helpers';
import { tokenLogin } from './settings-helpers';
import { react, test } from './server';

const project = '預設專案';

test('new member requests access and sees the project live after approval', async ({ page, server }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  const admin = await server.createAdmin();
  await call(server, admin, '/api/messages', 'POST', {
    project,
    requestId: requestId(),
    text: '歡迎加入測試專案',
  });
  const card = await call(server, admin, '/api/cards', 'POST', {
    project,
    requestId: requestId(),
    title: '測試加入後看到的卡',
  });
  await call(server, admin, '/api/admin/demo', 'POST');
  const member = await server.post('/api/join', { name: '林新人', role: 'UX' });
  const id = member.participant.participantId;
  expect((await call(server, member.token, '/api/me')).projects).not.toContain(project);
  await tokenLogin(page, server, member.token);
  const joinable = page.locator('.hub-joinable');
  await expect(joinable).toBeVisible();
  await expect(page.locator('.work-title h2')).toContainText('林新人');
  await expect(joinable.locator('.hub-join-row b').filter({ hasText: /^示範/ })).toHaveCount(0);
  await joinable.locator('[data-join-open="' + project + '"]').click();
  const dialog = page.getByRole('dialog');
  if (react) {
    await dialog
      .locator('.jl-row')
      .filter({ hasText: project })
      .getByRole('button', { name: '申請', exact: true })
      .click();
  }
  const form = dialog.locator(react ? '.jl-form' : '[data-jl-form="' + project + '"]');
  await form.locator('textarea').fill('想幫忙做手機畫面');
  await form.locator('button[type=submit]').click();
  await expect(dialog).toContainText('審核中');
  await dialog.locator('.modal-x, .modal-close').first().click();
  await expect(joinable).toContainText('核准後會自動更新');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(376);

  const requests = (await call(server, admin, '/api/join-requests')).items;
  const pending = requests.find(
    (item: { participantId: string; project: string }) =>
      item.participantId === id && item.project === project,
  );
  expect(pending).toBeTruthy();
  expect(
    (await call(server, admin, '/api/me/notices')).items.some(
      (item: { kind: string }) => item.kind === 'join_request',
    ),
  ).toBe(true);
  await call(server, admin, '/api/join-requests/' + pending.id + '/approve', 'POST', {
    role: '',
    readOnly: false,
  });
  const entry = page.locator('.project-entry[data-proj="' + project + '"]');
  await expect(entry).toBeVisible({ timeout: 12_000 });
  await expect(page.locator('#toast')).toContainText(/你已加入|已加入專案/);
  await entry.click();
  await expect(page.getByText('歡迎加入測試專案', { exact: true })).toBeVisible();
  expect(
    (await call(server, member.token, '/api/cards?project=' + encodeURIComponent(project))).items,
  ).toContainEqual(expect.objectContaining({ cardId: card.cardId }));

  const another = await call(server, admin, '/api/projects', 'POST', { name: '活動頁' });
  await call(
    server,
    member.token,
    '/api/projects/' + encodeURIComponent(another.id) + '/join-requests',
    'POST',
    { note: '' },
  );
  const rejected = (await call(server, admin, '/api/join-requests')).items.find(
    (item: { project: string }) => item.project === another.id,
  );
  await call(server, admin, '/api/join-requests/' + rejected.id + '/reject', 'POST', { reason: '人手已滿' });
  await expect(page.locator('#toast')).toContainText(/沒有核准|未核准/, { timeout: 12_000 });
  expect((await call(server, member.token, '/api/me')).projects).not.toContain(another.id);

  await page.setViewportSize({ width: 1280, height: 850 });
  await tokenLogin(page, server, admin, '/admin/members');
  await expect(page.getByText('新成員可以申請加入這個專案', { exact: true })).toBeVisible();
  await expect(page.locator('[data-pj-join]').first()).toHaveAttribute('aria-checked', 'true');
});
