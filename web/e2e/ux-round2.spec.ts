import { expect } from '@playwright/test';
import { call, openApp, setup } from './board-helpers';
import { test } from './server';

for (const language of ['zh', 'en'] as const) {
  const en = language === 'en';
  test('bilingual project and settings names ' + language, async ({ page, server }) => {
    const { token } = await setup(server);
    await call(server, token, '/api/my-ais', 'POST', {
      projects: ['預設專案'],
      name: 'UxFixture',
      roleKey: 'UX',
      role: '使用體驗',
      duties: 'x',
      style: 'x',
      autonomy: 'x',
      mustConfirm: 'x',
      handoff: 'x',
    });

    const project = en ? 'Default project' : '預設專案';
    await openApp(page, server, '/admin/projects', language);
    await expect(page.locator('.pm-prow .c-pname').getByText(project, { exact: true })).toBeVisible();
    await page.goto(server.url + '/admin/members');
    await expect(page.locator('[data-pm-proj="預設專案"] b')).toHaveText(project);
    await page.goto(server.url + '/admin/roles');
    await expect(page.locator('.pr-proj .pr-head b').filter({ hasText: project })).toBeVisible();

    await page.goto(server.url + '/p/main/settings/membership');
    const member = page.locator('.sm-row, .settings-detail').filter({ hasText: 'UxFixture' });
    await expect(member).toContainText(en ? 'User experience' : '使用體驗');
    await page.goto(server.url + '/p/main/settings/templates');
    const names = page.locator('.ctpl-row-main b');
    await expect(names.getByText(en ? 'Bug report' : 'Bug 回報', { exact: true })).toBeVisible();
    await expect(names.getByText(en ? 'Feature' : '功能', { exact: true })).toBeVisible();

    await page.goto(server.url + '/p/main/work');
    await page.locator('#card-new:visible, [data-tb-card-new]:visible').first().click();
    const form = page.locator('#card-new-form');
    await expect(
      form.locator('.seg-scope').getByRole('button', { name: en ? 'Note' : '備忘', exact: true }),
    ).toBeVisible();
    const more = form.locator('details.ui-fold');
    await expect(more.locator('summary .ui-chev')).toBeVisible();
    await more.locator('summary').click();
    await expect(more).toHaveAttribute('open', '');
  });

  test('knowledge base guide is separated from the action buttons ' + language, async ({ page, server }) => {
    await setup(server);
    await openApp(page, server, '/p/main/files', language);
    await page.locator('[data-tb-files-tab="kb"]:visible, [data-files-tab="kb"]:visible').first().click();
    const guide = page.locator('.kb-empty a[href="/help/6"]');
    await expect(guide).toBeVisible();
    const gap = await guide.evaluate(element => {
      const buttons = element.parentElement!.querySelector('.kb-empty-btns')!;
      return element.getBoundingClientRect().top - buttons.getBoundingClientRect().bottom;
    });
    expect(gap).toBeCloseTo(24);
  });
}
