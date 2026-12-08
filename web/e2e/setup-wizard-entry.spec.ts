import { expect, type Page } from '@playwright/test';
import { call } from './board-helpers';
import { passwordLogin, test, type Server } from './server';

test.use({ env: { AIGILE_TEST_PROJECTS: '0' } });

async function startSetup(page: Page, server: Server) {
  const { token } = await server.post('/api/auth/password', { username: 'admin', password: 'admin' });
  const username = 'setup.owner';
  const password = 'setup-password-123';
  await call(server, token, '/api/me/password', 'PUT', {
    username,
    currentPassword: 'admin',
    newPassword: password,
    newPasswordAgain: password,
  });
  const me = () => call<{ setupWizard?: boolean }>(server, token, '/api/me');
  expect((await me()).setupWizard).toBe(true);
  await page.goto(server.url);
  await passwordLogin(page, username, password);
  const wizard = page.locator('.modal.setup');
  await expect(wizard).toBeVisible();
  await expect(wizard.getByRole('textbox')).toBeVisible();
  return { wizard, me, token };
}

test('initial setup loads the demo and saves project admission at mobile width', async ({ page, server }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  const { wizard, token } = await startSetup(page, server);
  const {
    projects: [project],
  } = await call(server, token, '/api/me');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(376);
  await wizard.getByRole('button', { name: '載入示範資料', exact: true }).click();
  await expect(wizard.locator('.sw-demo')).toContainText('已載入示範資料');
  const demo = await call(server, token, '/api/admin/demo');
  expect(demo.loaded).toBe(true);
  expect((await call(server, token, '/api/me')).projects).toContain(demo.projectId);

  await wizard.locator('[data-sw=skip]').click();
  await expect(wizard.locator('#sw-pj-name')).toBeVisible();
  await wizard.locator('[data-sw=skip]').click();
  const admission = wizard.locator('[data-sw=pjjoin]');
  await expect(wizard.locator('.sw-pj-join')).toContainText('新成員可以申請加入');
  await expect(admission).toHaveAttribute('aria-checked', 'true');
  for (const open of [false, true]) {
    await admission.click();
    await expect(admission).toHaveAttribute('aria-checked', String(open));
    await expect.poll(async () => (await call(server, token, '/api/projects')).join[project].open).toBe(open);
  }
  await wizard.locator('[data-sw=skipall]').click();
  await expect(wizard).toHaveCount(0);
  await expect(page.getByTestId('app')).toBeVisible();
});

test('initial setup saves admission, copies AI onboarding and stays closed after completion', async ({
  page,
  server,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  const { wizard, me } = await startSetup(page, server);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(376);
  await wizard.locator('.modal-x').click();
  await expect(wizard).toHaveCount(0);
  expect((await me()).setupWizard).toBe(true);
  await page.reload();
  await expect(wizard).toBeVisible();
  await wizard.locator('#sw-group').fill('設定測試群組');
  await wizard.locator('[data-sw=group]').click();
  await expect.poll(async () => (await call(server, '', '/api/group')).name).toBe('設定測試群組');
  const slug = wizard.locator('#sw-pj-slug');
  await slug.fill('Setup URL');
  await wizard.locator('[data-sw=project]').click();
  await wizard.locator('[data-slug-use=setup-url]').click();
  await expect(slug).toHaveValue('setup-url');
  await wizard.locator('[data-sw=project]').click();
  const registration = wizard.locator('[data-sw=openjoin]');
  const previousRegistration = await registration.getAttribute('aria-checked');
  await registration.click();
  await expect(registration).toHaveAttribute(
    'aria-checked',
    previousRegistration === 'true' ? 'false' : 'true',
  );
  const projectJoin = wizard.locator('[data-sw=pjjoin]');
  const previousProjectJoin = await projectJoin.getAttribute('aria-checked');
  await projectJoin.click();
  await expect(projectJoin).toHaveAttribute(
    'aria-checked',
    previousProjectJoin === 'true' ? 'false' : 'true',
  );
  await wizard.locator('#sw-inv-name').fill('設定邀請成員');
  await wizard.locator('[data-sw=invite]').click();
  await expect(wizard.locator('.sw-links')).toContainText('設定邀請成員');
  await wizard.locator('[data-sw=next]').click();
  await wizard.locator('#sw-ai-name').fill('setup-helper');
  let linkRequests = 0;
  page.on('request', request => {
    if (request.url().endsWith('/onboarding-link')) linkRequests++;
  });
  await wizard.locator('[data-sw=ai]').click();
  const done = wizard.locator('[data-sw=done]');
  await done.click();
  const returnToCopy = page.locator('.confirm-root button[data-close]:not(.modal-x)');
  await expect(returnToCopy).toBeVisible();
  await expect(returnToCopy).toHaveClass(/primary/);
  await returnToCopy.click();
  await expect(wizard.locator('[data-sw=copyai]')).toBeVisible();
  expect(linkRequests).toBe(0);
  await expect(wizard.locator('.sw-text')).toBeHidden();
  await expect(wizard.locator('.sw-safety')).toContainText('請勿貼到群組');

  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  for (const tool of ['claude', 'codex', 'antigravity', 'copilot', 'other']) {
    await wizard.locator(`[data-sw-tool=${tool}]`).click();
    const copy = wizard.locator('[data-sw=copyai]');
    const onboarding = page.waitForResponse(
      response => /\/api\/my-ais\/[^/]+\/onboarding-link$/.test(response.url()) && response.ok(),
    );
    await copy.click();
    expect((await onboarding).request().postDataJSON()).toMatchObject({
      tool,
      autoStandby: !['copilot', 'other'].includes(tool),
      ...(tool !== 'other' ? { start: true } : {}),
    });
    await expect(copy).toContainText('✓');
  }
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: () => Promise.reject(new Error('Clipboard unavailable')),
      },
    });
    document.execCommand = () => false;
  });
  await wizard.locator('[data-sw-tool=codex]').click();
  await wizard.locator('[data-sw=copyai]').click();
  await expect(wizard.locator('.sw-text')).toBeVisible();
  await wizard.locator('[data-sw-tool=other]').click();
  await expect(wizard.locator('.sw-text')).toBeHidden();

  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => {} },
    });
  });
  await wizard.locator('[data-sw=copyai]').click();
  await expect(wizard.locator('[data-sw=copyai]')).toContainText('✓');

  const refreshed = page.waitForResponse(
    response => new URL(response.url()).pathname === '/api/me' && response.ok(),
  );
  await wizard.locator('[data-sw=done]').click();
  await refreshed;
  await expect.poll(async () => (await me()).setupWizard).toBeFalsy();
  await expect(page.getByTestId('app')).toBeVisible();
  await expect(wizard).toHaveCount(0);
});

test('skipping setup shows the next steps and lets an administrator reopen setup', async ({
  page,
  server,
}) => {
  const { wizard } = await startSetup(page, server);
  await wizard.locator('[data-sw=skipall]').click();
  const reopen = page.locator('[data-next=wizard]');
  await expect(reopen).toBeVisible();
  await reopen.click();
  await expect(wizard).toBeVisible();
  await expect(wizard.locator('[data-sw=group]')).toBeVisible();
});

test('English setup footer fits on one line at mobile width', async ({ page, server }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'en'));
  const { wizard } = await startSetup(page, server);
  const actions = wizard.locator('[data-sw=skipall], [data-sw=skip], [data-sw=group]');
  await expect(actions).toHaveText(['Skip all', 'Skip', 'Save & next']);
  const positions = await actions.evaluateAll(elements =>
    elements.map(button => {
      const rect = button.getBoundingClientRect();
      return { middle: rect.top + rect.height / 2, right: rect.right };
    }),
  );
  expect(positions.every(p => Math.abs(p.middle - positions[0]!.middle) < 1 && p.right <= 375)).toBe(true);
});
