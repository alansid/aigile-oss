import { expect } from '@playwright/test';
import { call, openApp } from './board-helpers';
import { test } from './server';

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

  await page.goto(server.url + '/hub');
  await page.locator('.topbar .av-btn:visible').first().click();
  await page.locator('[data-av=workspaces]:visible').click();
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
