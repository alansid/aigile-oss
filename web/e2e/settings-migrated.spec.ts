import { expect } from '@playwright/test';
import { call, openApp, setup } from './board-helpers';
import { react, test } from './server';

const project = encodeURIComponent('預設專案');

test('repository connection results follow the draft row when it moves', async ({ page, server }) => {
  const token = await server.createAdmin();
  const endpoint = `/api/projects/${project}/repo`;
  const items = ['platform', 'docs'].map((name, i) => ({
    name,
    url: `https://github.com/example/${name}`,
    branch: 'main',
    primary: i === 0,
  }));
  await call(server, token, endpoint, 'PUT', { items });
  await page.route('**/repo/test', route => {
    const { url } = route.request().postDataJSON() as { url: string };
    return url.endsWith('/platform')
      ? route.fulfill({ json: { repository: 'example/platform', branch: 'main', sha: 'a'.repeat(40) } })
      : route.fulfill({ status: 404, json: { error: { message: 'Repository not found' } } });
  });
  await page.setViewportSize({ width: 375, height: 860 });
  await openApp(page, server, '/p/main/settings/repositories', 'en');
  const rows = page.locator('#repo-form .repo-row');
  await expect(rows).toHaveCount(2);
  await rows.nth(0).locator('[data-repo-test]').click();
  await expect(rows.nth(0).locator('[data-repo-result]')).toContainText('aaaaaaa');
  await rows.nth(1).locator('[data-repo-test]').click();
  await expect(rows.nth(1).locator('[data-repo-result]')).toContainText('Repository not found');
  await rows.nth(0).locator('.repo-grip').press('ArrowDown');
  await expect(rows.nth(1).locator('[data-repo-result]')).toContainText('example/platform');
  await expect(rows.nth(0).locator('[data-repo-result]')).toContainText('Repository not found');

  const add = page.locator('#repo-form .repo-add');
  for (let i = 0; i < 3; i++) await add.click();
  await expect(add).toBeDisabled();
  await expect(rows.last().locator('[data-remove]')).toHaveAttribute('aria-label', /.+/);
  await rows.last().locator('[data-remove]').click();
  await expect(add).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  const projects = await call<{ items: { repositories?: { name: string }[] }[] }>(
    server,
    token,
    '/api/projects',
  );
  expect(projects.items.find(p => p.repositories?.length)?.repositories?.map(p => p.name)).toEqual([
    'platform',
    'docs',
  ]);
});

test('personal introduction saves fields and accepts an AI suggestion', async ({ page, server }) => {
  const { token, ai, meId } = await setup(server);
  await call(server, ai, `/api/participants/${meId}/intro/suggestions`, 'POST', {
    field: 'skills',
    value: 'Design QA',
    reason: 'Based on the last review',
  });
  await page.setViewportSize({ width: 375, height: 860 });
  await page.addInitScript(() => localStorage.setItem('aigile-switch-set-tab', 'me'));
  await openApp(page, server, '/', 'en');
  await page.locator('.av-btn:visible').first().click();
  if (react) {
    await page
      .locator('#av-menu, #m-av-menu')
      .getByRole('menuitem', { name: /Personal settings|\u500b\u4eba\u8a2d\u5b9a/ })
      .click();
  } else {
    await page.locator('#av-menu [data-av=settings]').click();
  }
  if (react) await page.getByRole('tab', { name: 'Profile' }).click();
  const intro = page.locator('[data-my-intro]');
  await expect(intro).toContainText('Design QA');
  await intro.locator('textarea').first().fill('Draft product reports');
  await intro.locator('[data-save]').click();
  async function values() {
    return (await call<{ fields: { field: string; value: string }[] }>(server, token, '/api/me/intro'))
      .fields;
  }
  await expect
    .poll(values)
    .toContainEqual(expect.objectContaining({ field: 'business', value: 'Draft product reports' }));
  const suggestion = intro.locator('.intro-suggestion');
  await suggestion
    .getByRole('button', { name: /Accept suggestion|Accept|Apply|採用/ })
    .first()
    .click();
  await expect(suggestion).toHaveCount(0);
  await expect.poll(values).toContainEqual(expect.objectContaining({ field: 'skills', value: 'Design QA' }));
});

test('team introduction shows persisted fields to a project member', async ({ page, server }) => {
  const { token, meId } = await setup(server);
  await call(server, token, '/api/me/intro', 'PATCH', {
    edits: [{ field: 'business', value: 'Maintains the public schedule' }],
  });
  // 管理員要有這個專案的角色才會列在團隊頁
  await call(server, token, `/api/participants/${meId}/project-roles`, 'PUT', {
    roles: { 預設專案: 'PM' },
  });
  await openApp(page, server, '/p/main/team', 'en');
  const row = page.locator(`.project-member[data-tm-id="${meId}"]`);
  await row.locator('summary').click();
  await row.locator('[data-intro-open]').first().click();
  await expect(page.locator('[data-member-intro]:visible')).toContainText('Maintains the public schedule');
});
