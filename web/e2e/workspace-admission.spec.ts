import { expect } from '@playwright/test';
import { call, openApp } from './board-helpers';
import { admin, react, test } from './server';
import { tokenLogin } from './settings-helpers';

test('workspace attachment retention can override and inherit the platform default', async ({
  page,
  server,
}) => {
  const owner = await server.createAdmin();
  await openApp(page, server, '/admin/platform');
  const platform = page.locator('[data-platform-retention]');
  await platform.locator('[data-retention-hours]').selectOption('6');
  await platform.locator('[data-save-retention]').click();
  await expect(platform.getByRole('status')).toContainText(/Saved|已儲存/);
  const config = () => call<{ fileTtl: { hours: number } }>(server, owner, '/api/platform/settings');
  expect((await config()).fileTtl.hours).toBe(6);

  if (react) {
    await page.locator('[data-adm="audit"]').click();
  } else {
    await page.goto(server.url + '/hub');
    await page.locator('.topbar .av-btn:visible').first().click();
    await page.locator('[data-av=workspaces]:visible').click();
  }
  const workspace = page.locator('[data-workspace-retention]');
  const loadTtl = async () => {
    const response = await fetch(server.url + '/api/file-ttl', {
      headers: { Authorization: `Bearer ${owner}`, 'X-Aigile-Workspace': 'default' },
    });
    expect(response.ok).toBe(true);
    return response.json() as Promise<{ hours: number; workspaceHours: number | null }>;
  };
  await workspace.locator('[data-retention-hours]').selectOption('72');
  await workspace.locator('[data-save-retention]').click();
  await expect.poll(loadTtl).toMatchObject({ hours: 72, workspaceHours: 72 });
  expect((await config()).fileTtl.hours).toBe(6);

  await workspace.locator('[data-retention-hours]').selectOption('');
  await workspace.locator('[data-save-retention]').click();
  await expect.poll(loadTtl).toMatchObject({ hours: 6, workspaceHours: null });
});

test('secondary workspace invites admit new and existing accounts and roster removal stays scoped', async ({
  browser,
  page,
  server,
}) => {
  test.setTimeout(75_000);
  await server.createAdmin();
  const device = (await server.post('/api/auth/password', admin)).token;
  await server.post('/api/auth/reauth', { password: admin.password }, device);
  const existing = await server.post('/api/join', {
    name: 'Existing',
    username: 'existing.ws',
    password: 'fixture-pw-123',
    passwordAgain: 'fixture-pw-123',
  });
  const manager = await server.post('/api/join', { name: 'WorkspaceManager' });
  await call(
    server,
    device,
    '/api/participants/' + manager.participant.participantId + '/workspace-role',
    'PUT',
    {
      role: 'admin',
    },
  );
  const scoped = async (token: string, workspace: string, path: string, method = 'GET', body?: unknown) => {
    const response = await fetch(server.url + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + token,
        'X-Aigile-Workspace': workspace,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    expect(response.ok, method + ' ' + path).toBe(true);
    return response.json();
  };
  const { id: workspace } = await scoped(device, 'default', '/api/workspaces', 'POST', { name: 'BetaQA' });
  const { id: project } = await scoped(device, workspace, '/api/projects', 'POST', {
    name: 'Beta review',
    slug: 'beta-review',
  });
  await openApp(page, server, '/hub');
  const settings = async () => {
    await page.locator('.topbar .av-btn:visible').first().click();
    await page.locator('[data-av=workspaces]:visible').click();
  };
  await settings();
  if (react) {
    await page.getByRole('button', { name: /^目前工作區/ }).click();
    await page.locator(`[role="option"][data-value="${workspace}"]`).click();
    await page.locator('[data-switch-workspace="' + workspace + '"]').click();
  } else {
    await page.locator('[data-switch-workspace="' + workspace + '"]').click();
  }
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('aigile-workspace'))).toBe(workspace);
  if (react) {
    await page.waitForURL('**/hub');
    await expect(page.locator('.topbar .av-btn:visible').first()).toBeVisible();
  }
  const invite = async (name: string, role: 'member' | 'admin') => {
    if (react) {
      await settings();
      await page.locator('[data-go-admin]').click();
      await page.locator('[data-adm="invites"]').click();
      await page.locator('[data-pm-invite]').click();
    } else {
      await settings();
      await page.getByRole('dialog').getByRole('button', { name: '邀請成員', exact: true }).click();
    }
    const form = page.locator('#inv-new');
    await form.locator('input[name=projects]').check();
    if (role === 'admin') {
      if (react) {
        await form.getByTestId('inv-access-' + project).click();
        await page.locator('[role=option][data-value=admin]').click();
      } else {
        await form.locator('[data-inv-access="' + project + '"]').evaluate((el: HTMLSelectElement) => {
          el.value = 'admin';
          el.dispatchEvent(new Event('change', { bubbles: true }));
        });
      }
    }
    await form.locator('[name=name]').fill(name);
    await form.evaluate((el: HTMLFormElement) => el.requestSubmit());
    const url = (await page.locator('#inv-url').textContent())!.trim();
    await page.keyboard.press('Escape');
    return url;
  };
  const existingUrl = await invite('JoinedBeta', 'admin');
  const newcomerUrl = await invite('NewBeta', 'member');

  let joinedName: string;
  const guest = await browser.newPage({ viewport: { width: 375, height: 800 } });
  try {
    await guest.addInitScript(() => localStorage.setItem('aigile-lang', 'en'));
    await guest.goto(existingUrl);
    await expect(guest.locator('.inv-group')).toHaveText('BetaQA');
    await expect(guest.locator('.inv-meta')).toContainText('Admin');
    expect(await guest.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(376);
    const form = guest.locator('#inv-form');
    await form.locator('[data-invite-mode], [data-testid=invite-mode]').selectOption('existing');
    const name = form.locator('[name=name]');
    await name.fill(admin.name);
    await form.locator('[name=accountName]').fill('existing.ws');
    await form.locator('[name=accountPassword]').fill('fixture-pw-123');
    await form.evaluate((el: HTMLFormElement) => el.requestSubmit());
    await expect(name).toHaveValue(new RegExp('^' + admin.name + '-'));
    joinedName = await name.inputValue();
    await Promise.all([
      guest.waitForURL('**/hub'),
      form.evaluate((el: HTMLFormElement) => el.requestSubmit()),
    ]);
    expect(await guest.evaluate(() => sessionStorage.getItem('aigile-workspace'))).toBe(workspace);
    const roster = await scoped(device, workspace, '/api/roster');
    const existingId = existing.participant.participantId;
    expect(
      roster.members.find((item: { participantId: string }) => item.participantId === existingId).memberships,
    ).toContainEqual(expect.objectContaining({ project, role: 'admin' }));

    await guest.evaluate(() => {
      localStorage.removeItem('aigile-switch-token');
      sessionStorage.clear();
    });
    await guest.goto(newcomerUrl);
    await form.locator('[name=username]').fill('new-beta-person');
    await form.locator('[name=password]').fill('fixture-pw-123');
    await form.locator('[name=passwordAgain]').fill('fixture-pw-123');
    await Promise.all([
      guest.waitForURL('**/hub'),
      form.evaluate((el: HTMLFormElement) => el.requestSubmit()),
    ]);
    await expect(guest.locator('#app')).toBeVisible();
    const token = await guest.evaluate(() => localStorage.getItem('aigile-switch-token'));
    expect((await scoped(token!, workspace, '/api/me')).projects).toContain(project);
  } finally {
    await guest.close();
  }

  if (react) {
    await settings();
    await page.locator('[data-go-admin]').click();
    await page.locator('[data-adm="members"]').click();
    const row = page.locator('[data-ws-roster-person]').filter({ hasText: joinedName }).last();
    await expect(row).not.toContainText('停用');
    await row.getByRole('button', { name: /移出/ }).click();
    await page.locator('.confirm-root [data-ok]').click();
    await expect(row).toHaveCount(0);
  } else {
    await settings();
    await page.getByRole('button', { name: '工作區名冊', exact: true }).click();
    const row = page.locator('[data-person], .settings-detail').filter({ hasText: joinedName }).last();
    await expect(row).not.toContainText('停用');
    await row.getByRole('button', { name: /移出工作區/ }).click();
    await page.locator('.confirm-root [data-ok]').click();
    await expect(row).toHaveCount(0);
  }
  expect((await scoped(existing.token, 'default', '/api/me')).participantId).toBe(
    existing.participant.participantId,
  );
  await tokenLogin(page, server, manager.token, '/admin/platform');
  await expect(page.locator('[data-platform-retention]')).toHaveCount(0);
});
