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
  return { wizard, me };
}

test('initial setup saves admission, copies AI onboarding and stays closed after completion', async ({
  page,
  server,
}) => {
  const { wizard, me } = await startSetup(page, server);
  await wizard.locator('.modal-x').click();
  await expect(wizard).toHaveCount(0);
  expect((await me()).setupWizard).toBe(true);
  await page.reload();
  await expect(wizard).toBeVisible();
  await wizard.locator('[data-sw=skip]').click();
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
  await wizard.locator('[data-sw=next]').click();
  await wizard.locator('#sw-ai-name').fill('setup-helper');
  await wizard.locator('[data-sw=ai]').click();
  const done = wizard.locator('[data-sw=done]');
  await done.click();
  const returnToCopy = page.locator('.confirm-root button[data-close]:not(.modal-x)');
  await expect(returnToCopy).toBeVisible();
  await expect(returnToCopy).toHaveClass(/primary/);
  await returnToCopy.click();
  await expect(wizard.locator('[data-sw=copyai]')).toBeVisible();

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
  await expect(reopen).toHaveCount(0);
});
