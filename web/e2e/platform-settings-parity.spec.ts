import { expect } from '@playwright/test';
import { call } from './board-helpers';
import { admin, passwordLogin, test } from './server';

for (const lang of ['zh', 'en'] as const) {
  test('platform settings parity ' + lang, async ({ page, server }) => {
    test.setTimeout(70_000);
    const token = await server.createAdmin();
    const label = (zh: string, en: string) => (lang === 'zh' ? zh : en);
    await page.addInitScript(value => localStorage.setItem('aigile-lang', value), lang);
    await page.goto(server.url);
    await passwordLogin(page, admin.username, admin.password);
    await expect(page.getByTestId('app')).toBeVisible();

    await page.goto(server.url + '/admin/platform');
    const recovery = page.locator('[data-platform-recovery]');
    const days = recovery.locator('input[name=days]');
    await expect(days).toHaveValue('30');
    await days.fill('45');
    await recovery.getByRole('button', { name: label('儲存', 'Save'), exact: true }).click();
    const reauth = page.locator('#device-reauth input[type=password]');
    await expect(reauth).toBeVisible();
    await reauth.fill(admin.password);
    await reauth.press('Enter');
    await expect(recovery.getByRole('status')).toContainText(label('已儲存', 'Saved'));
    expect((await call(server, token, '/api/platform/settings')).recoveryDays).toBe(45);
    await page.route(
      '**/api/platform/settings',
      async route => {
        if (route.request().method() !== 'PUT') return route.continue();
        await route.fulfill({
          status: 400,
          json: { error: { code: 'INVALID_REQUEST', message: 'Fixture recovery policy error' } },
        });
      },
      { times: 1 },
    );
    await days.fill('60');
    await recovery.getByRole('button', { name: label('儲存', 'Save'), exact: true }).click();
    await expect(recovery.getByRole('status')).toContainText('Fixture recovery policy error');
    await expect(days).toHaveValue('60');

    await page.goto(server.url + '/admin/group');
    const templates = page.locator('[data-platform-templates]');
    await templates.getByRole('button', { name: label('管理範本', 'Manage templates') }).click();
    await templates
      .getByRole('button', { name: label('＋ 新增全平台範本', '+ Add platform template') })
      .click();
    const form = page.locator('.fa-template-form');
    await form.locator('[name=name]').fill('Audit template');
    await form.locator('[name=url]').fill('https://example.com/hook/{project}');
    await form.getByRole('button', { name: label('存範本', 'Save template') }).click();
    const row = templates.getByRole('row').filter({ hasText: 'Audit template' });
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: label('改', 'Edit'), exact: true }).click();
    await form.locator('[name=name]').fill('Edited template');
    await form.getByRole('button', { name: label('存範本', 'Save template') }).click();
    await expect(templates.getByRole('row').filter({ hasText: 'Edited template' })).toBeVisible();
    if (process.env.WEB === 'react') {
      const edited = templates.getByRole('row').filter({ hasText: 'Edited template' });
      await edited.getByRole('button', { name: label('刪除', 'Delete'), exact: true }).click();
      await page.getByTestId('confirm-ok').click();
      await expect(edited).toHaveCount(0);
      const builtin = templates.getByRole('row').filter({ hasText: 'Slack' });
      await builtin.getByRole('button', { name: label('複製', 'Copy'), exact: true }).click();
      await expect(form.locator('[name=name]')).toHaveValue(/Slack/);
      await form.locator('[name=name]').fill('Copied template');
      await form.getByRole('button', { name: label('存範本', 'Save template') }).click();
      await expect(templates.getByRole('row').filter({ hasText: 'Copied template' })).toBeVisible();
    }

    const settings = '/p/main/settings';
    const header = page.locator('.project-settings-header > span');
    await page.goto(server.url + settings + '/membership');
    await expect(header).toHaveText(label('預設專案', 'Default project'));
    const add = page.locator('.settings-content [data-sm-add]');
    await expect(add).toContainText(label('加入成員', 'Add member'));
    await add.click();
    await expect(page.locator('.sm-add-menu')).toBeVisible();

    await call(server, token, '/api/projects/' + encodeURIComponent('預設專案'), 'PATCH', {
      name: 'Custom project',
    });
    for (const section of ['basics', 'repositories', 'membership']) {
      await page.goto(server.url + settings + '/' + section);
      await expect(header).toHaveText('Custom project');
    }
  });
}
