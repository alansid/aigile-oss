// 原 scripts/project-access-ui-test.js 的專案存取、看板欄位順序、唯讀（英文）、復原期限與重新驗證、管理稽核、復原區
// 舊測試保留供比對看板同類別移欄、建專案帶範本、建案申請與切換工作區
// 新 API 的回應固定在頁面裡（跟舊腳本同一份），能單獨驗證前端送出的權限與欄位
import { expect } from '@playwright/test';
import { react, test } from './server';
import { installFixture } from './project-access-fixture.js';
import { ok, tokenLogin } from './settings-helpers';

type FixtureWindow = Window & {
  fixtureCalls: { path: string; method: string; body?: unknown }[];
  testRestored?: boolean;
  denyPreview?: boolean;
  noExpired?: boolean;
};

test('專案存取與看板欄位、唯讀英文、復原期限重新驗證、管理稽核與復原區', async ({ page, server }) => {
  const person = await ok(server, null, '/api/join', 'POST', { name: '測試管理員', role: 'PO' });
  await page.addInitScript(
    `(${installFixture.toString()})(${JSON.stringify(person.participant.participantId)})`,
  );
  const calls = (path: string, method: string) =>
    page.evaluate(
      ([p, m]) =>
        (window as unknown as FixtureWindow).fixtureCalls.filter(c => c.path === p && c.method === m),
      [path, method] as const,
    );
  const modal = page.locator('.modal').last();
  const closeModal = async () => {
    await page.keyboard.press('Escape');
    await expect(page.locator('.modal:visible')).toHaveCount(0);
  };
  const open = (path: string) => tokenLogin(page, server, person.token, path);

  await open('/p/main/settings/basics');
  await page.locator('[data-project-access]').click();
  await page.locator('[data-visibility]').selectOption('private');
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('fixtureVisibility'))).toBe('private');
  await closeModal();
  await page.locator('[data-project-columns]').click();
  await page.locator('[data-sid="col0"] [data-move-down]').click();
  await page.locator('[data-save-order]').click();
  await expect
    .poll(async () => (await calls('/api/projects/預設專案/statuses/order', 'PUT')).at(-1)?.body)
    .toEqual({ ids: ['col1', 'col0', 'col2', 'testing'] });
  await closeModal();

  // 唯讀、英文
  await page.evaluate(() => {
    sessionStorage.setItem('fixtureViewer', 'true');
    localStorage.setItem('aigile-lang', 'en');
  });
  // 用登入碼開頁會換成「這台裝置」的登入。故意讓那個請求慢一點：開頁馬上按，視窗不能在換完之後被收掉
  await page.route('**/api/auth/code', async route => {
    await new Promise(done => setTimeout(done, 1500));
    await route.continue();
  });
  const swapped = page.waitForResponse('**/api/auth/code');
  await open('/p/main/settings/basics');
  await page.locator('[data-project-access]').click();
  await (await swapped).finished();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('aigile-switch-token')))
    .not.toBe(person.token);
  await expect(page.locator('[data-visibility]')).toBeDisabled();
  await page.unroute('**/api/auth/code');
  await expect(page.locator('[data-visibility] option[value="private"]')).toHaveText('Private');
  await expect(page.locator('[data-remove-member]')).toHaveCount(0);
  await closeModal();

  // 復原期限：要重新驗證，取消不重送，通過後只重試一次
  const policyWrites = async () => (await calls('/api/workspace/delete-policy', 'PUT')).length;
  await open('/admin/audit');
  await page.locator('[data-recovery-policy]').click();
  const save = modal.locator('form button.btn.primary').first();
  await save.click();
  const reauth = page.locator('#device-reauth');
  await expect(reauth).toBeVisible();
  await page.locator('.confirm-root button', { hasText: /^(取消|Cancel)$/ }).click();
  await expect(reauth).toHaveCount(0);
  expect(await policyWrites()).toBe(1);
  await save.click();
  await reauth.locator('[name="username"], input[autocomplete="username"]').first().fill('fixture-user');
  await reauth.locator('input[type="password"]').fill('fixture');
  await reauth.locator('input[type="password"]').press('Enter');
  await expect.poll(policyWrites).toBe(3);
  await closeModal();

  await page.locator('[data-management-audit]').click();
  await expect(modal).toContainText('project.restore');
  await closeModal();

  // 復原區與已過復原期的專案
  await page.locator('[data-recovery-center]').click();
  await page.locator('[data-restore-row]').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as FixtureWindow).testRestored)).toBe(true);
  await expect(page.locator('[data-restore-row]')).toHaveCount(0);
  await page.locator('[data-expired-projects]').click();
  await page.locator('[data-preview-project]').click();
  const preview = page.locator('[data-expired-preview]');
  await expect(preview).toContainText(/Approval records\s*2/);
  await expect(preview).toContainText(/Cards\s*7/);
  await expect(page.locator('[data-expired-preview] button, [data-restore-row]')).toHaveCount(0);
  await page.evaluate(() => ((window as unknown as FixtureWindow).denyPreview = true));
  await page.locator('[data-preview-project]').click();
  await expect(modal.locator('[role="alert"]')).not.toHaveText('');
  await expect(preview).toHaveText('');
  await page.evaluate(() => ((window as unknown as FixtureWindow).noExpired = true));
  await page.locator('[data-back]').click();
  await page.locator('[data-expired-projects]').click();
  await expect(page.locator('[data-expired-list]')).toContainText(
    'No projects are past their recovery period',
  );
});

test('公司登入失敗後清除密碼', async ({ page, server }) => {
  const person = await ok(server, null, '/api/join', 'POST', { name: '測試管理員', role: 'PO' });
  await page.addInitScript(
    `(${installFixture.toString()})(${JSON.stringify(person.participant.participantId)})`,
  );
  await page.goto(server.url);
  const form = page.locator('#directory-form');
  await page.locator('#directory-signin summary').click();
  await form.locator('[name=username]').fill('fixture-user');
  await form.locator('[name=password]').fill('fixture');
  await form.locator('button[type=submit]').click();
  await expect(form.locator('[role=alert]')).not.toBeEmpty();
  await expect(form.locator('[name=password]')).toHaveValue('');
  await expect
    .poll(() =>
      page.evaluate(() => (window as Window & { fixtureDirectoryAttempt?: string }).fixtureDirectoryAttempt),
    )
    .toBe('fixture-user');
});

test('名冊確認公司身分後綁定指定成員', async ({ page, server }) => {
  const person = await ok(server, null, '/api/join', 'POST', { name: '測試管理員', role: 'PO' });
  await page.addInitScript(
    `(${installFixture.toString()})(${JSON.stringify(person.participant.participantId)})`,
  );
  await tokenLogin(page, server, person.token, '/p/main/settings/basics');
  await page.locator('.av-btn').first().click();
  await page.locator('[data-av=workspaces]').click();
  if (react) {
    await page.locator('[data-go-admin]').click();
    await expect(page.getByTestId('admin-page')).toBeVisible();
    await page.locator('[data-adm="members"]').click();
    await page
      .locator(`[data-ws-roster-person="${person.participant.participantId}"]`)
      .getByRole('button', { name: /連結公司身分|Link company identity/ })
      .click();
  } else {
    await page.getByRole('button', { name: /工作區名冊|Workspace roster/ }).click();
    await page.getByRole('button', { name: /連結公司身分|Link company identity/ }).click();
  }
  const lookup = page.getByRole('dialog').last().locator('form');
  await lookup.locator('input').fill('fixture-user');
  await lookup.locator('button[type=submit]').click();
  await expect(page.getByRole('dialog').last()).toContainText('fixture-user');
  await page.getByRole('button', { name: /確認連結|Confirm link/ }).click();
  const path = `/api/participants/${person.participant.participantId}/directory-identity`;
  await expect
    .poll(() =>
      page.evaluate(
        p =>
          (window as unknown as FixtureWindow).fixtureCalls.findLast(c => c.path === p && c.method === 'PUT')
            ?.body,
        path,
      ),
    )
    .toEqual({ directoryId: '12a34567-a1b2-4c3d-a321-ab1234567890' });
  await expect(page.getByRole('button', { name: /連結公司身分|Link company identity/ })).toBeVisible();
});
