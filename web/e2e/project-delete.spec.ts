// 原 scripts/project-delete-ui-test.js（已刪）：已封存專案移到復原區（確認框寫明數量、暫停的 AI、復原期、要輸入專案名）、再驗證、復原區與還原、375 不橫向捲動
import { expect } from '@playwright/test';
import { test } from './server';
import { noHScroll, ok, tokenLogin } from './settings-helpers';

test('封存的專案刪到復原區：確認框、輸入名稱、再驗證、復原區與還原', async ({ page, server }) => {
  test.slow();
  const join = async (name: string, role: string) =>
    (await ok(server, null, '/api/join', 'POST', { name, role })) as {
      token: string;
      participant: { participantId: string };
    };
  const liu = await join('林志明', 'PO');
  const wang = await join('陳小美', 'UX');
  const created = (await ok(server, liu.token, '/api/projects', 'POST', { name: '舊專案', code: 'OLD' })) as {
    items: { id: string; name: string }[];
  };
  const pid = created.items.find(p => p.name === '舊專案')!.id;
  await ok(server, liu.token, `/api/participants/${wang.participant.participantId}/projects`, 'PUT', {
    projects: ['預設專案', pid],
  });
  const ai = (await ok(server, liu.token, '/api/my-ais', 'POST', {
    projects: [pid],
    roleKey: 'PG',
    role: 'PG',
    name: '舊專案的AI',
    duties: 'x',
    style: 'x',
    autonomy: 'x',
    mustConfirm: 'x',
    handoff: 'x',
  })) as { participantId: string };
  for (let i = 0; i < 3; i++)
    await ok(server, liu.token, '/api/messages', 'POST', {
      project: pid,
      text: '舊專案訊息 ' + i,
      requestId: 'm' + i,
    });
  await ok(server, liu.token, `/api/projects/${encodeURIComponent(pid)}/archive`, 'POST');
  const password = 'project-ui-password';
  await ok(server, liu.token, '/api/me/password', 'PUT', {
    username: 'project-admin',
    newPassword: password,
    newPasswordAgain: password,
  });
  const device = (await ok(server, null, '/api/auth/password', 'POST', {
    username: 'project-admin',
    password,
  })) as { token: string };

  await page.setViewportSize({ width: 375, height: 812 });
  const openProjects = async () => {
    await tokenLogin(page, server, device.token, '/admin/projects');
    await expect(page.locator('.pm-ptable')).toBeVisible();
  };
  const archivedRow = page.locator('tr.pm-prow.archived').filter({ hasText: '舊專案' });
  const purge = archivedRow.getByRole('button', { name: /刪除專案|Delete project/ });
  await openProjects();
  await expect(purge).toBeVisible();
  await expect(
    page.locator('tr.pm-prow:not(.archived)').getByRole('button', { name: /刪除專案|Delete project/ }),
  ).toHaveCount(0);
  expect(await noHScroll(page)).toBe(true);

  await purge.click();
  const confirm = page.locator('.confirm-root .modal, .confirm-root.modal, .modal.confirm-root').first();
  await expect(confirm).toBeVisible();
  const msg = (await confirm.textContent()) ?? '';
  for (const k of [
    '刪除已封存專案？',
    '天內復原為封存狀態',
    '訊息 3',
    '卡片 0',
    '將暫停的 AI',
    '舊專案的AI',
    '請輸入「舊專案」確認',
  ])
    expect(msg, k).toContain(k);
  const ok_ = confirm.locator('[data-ok]');
  await expect(ok_).toBeDisabled();
  await expect(ok_).toHaveClass(/danger/);
  expect(await noHScroll(page)).toBe(true);
  const typed = confirm.locator('input[type="text"]');
  await typed.fill('舊專');
  await expect(ok_).toBeDisabled();
  await typed.fill('舊專案');
  await expect(ok_).toBeEnabled();
  await ok_.click();

  const reauth = page.locator('#device-reauth');
  await expect(reauth.locator('input[type=password]')).toBeVisible();
  await reauth.locator('input[type=password]').fill(password);
  await reauth.locator('input[type=password]').press('Enter');
  await expect(archivedRow).toHaveCount(0);
  expect(((await ok(server, wang.token, '/api/me')) as { name: string }).name).toBeTruthy();

  await page.locator('[data-recovery-center]').click();
  const modal = page.locator('#modal-root .modal, .modal').last();
  const restore = modal.locator('[data-restore-kind="0"], [data-restore-row]').first();
  await expect(restore).toBeVisible();
  await expect(modal).toContainText(/舊專案[\s\S]*可復原至/);
  await expect(
    modal.locator('[data-recovery-deadline], [data-restore-row] ~ *, .settings-detail').first(),
  ).toContainText(/剩餘 (29|30) 天/);
  expect(await noHScroll(page)).toBe(true);

  await page.evaluate(() => localStorage.setItem('aigile-lang', 'en'));
  await openProjects();
  await page.locator('[data-recovery-center]').click();
  await expect(modal).toContainText(/Deleted projects[\s\S]*舊專案[\s\S]*Recoverable until/);
  await modal.locator('[data-restore-kind="0"], [data-restore-row]').first().click();
  await page.keyboard.press('Escape');
  await expect(archivedRow.getByRole('button', { name: /^(還原|Restore)$/ })).toBeVisible();
  const mine = (await ok(server, liu.token, '/api/my-ais')) as { items: { participantId: string }[] };
  expect(mine.items.some(a => a.participantId === ai.participantId)).toBe(true);
});
