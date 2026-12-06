import { expect } from '@playwright/test';
import { call, openApp, requestId } from './board-helpers';
import { passwordLogin, test } from './server';

test('project requests appear live and only the workspace administrator can approve', async ({
  browser,
  page,
  server,
}) => {
  const owner = await server.createAdmin();
  const password = 'member-password-123';
  const { token: member } = await server.post('/api/join', {
    name: 'ProjectRequester',
    username: 'project.requester',
    password,
    passwordAgain: password,
  });
  await call(server, owner, '/api/workspace/settings', 'PUT', { createProjects: 'approval' });

  await openApp(page, server, '/hub');
  const reviewer = page.getByRole('dialog');
  await page.locator('.topbar .av-btn:visible').first().click();
  await page.locator('[data-av=workspaces]:visible').click();
  await reviewer.locator('[data-project-requests]').click();
  await expect(reviewer).toBeVisible();

  const requester = await browser.newPage();
  try {
    await requester.goto(server.url);
    await passwordLogin(requester, 'project.requester', password);
    await expect(requester.getByTestId('app')).toBeVisible();
    await requester.goto(server.url + '/hub');
    await requester.locator('.hub-side [data-hub-newproj]').click();

    const title = 'Shared QA sandbox';
    const form = requester.locator('#np-form');
    await form.locator('[name=name]').fill(title);
    await form.locator('[name=reason]').fill('Run browser checks.');
    const created = requester.waitForResponse(
      response =>
        response.url().endsWith('/api/project-creation-requests') &&
        response.request().method() === 'POST' &&
        response.ok(),
    );
    await requester.locator('#np-form button[type=submit], button[form=np-form]').click();
    const { id } = await (await created).json();
    await page.bringToFront();

    const incoming = reviewer.locator('[data-request-row]').filter({ hasText: title });
    await expect(incoming).toBeVisible({ timeout: 20000 });
    await incoming.locator('[data-request-details]').click();
    const approve = reviewer.locator('button[value=approve]');
    await expect(approve).toBeVisible();

    let writes = 0;
    page.on('request', req => {
      if (req.url().endsWith(`/api/project-creation-requests/${id}/approve`) && req.method() === 'POST')
        writes++;
    });
    await approve.evaluate(button => {
      const target = button as HTMLButtonElement;
      target.click();
      target.click();
    });
    await expect(incoming).toBeVisible();
    expect(writes).toBe(1);
    await expect
      .poll(async () =>
        (await call<{ items: { name: string }[] }>(server, member, '/api/projects')).items.some(
          project => project.name === title,
        ),
      )
      .toBe(true);

    const withdrawable = 'Temporary QA sandbox';
    await call(server, member, '/api/project-creation-requests', 'POST', {
      name: withdrawable,
      reason: 'Temporary',
      requestId: requestId(),
    });
    const openHistory = requester.getByRole('dialog');
    if (await openHistory.isVisible()) await openHistory.locator('.modal-x').click();
    await requester.locator('.topbar .av-btn:visible').first().click();
    await requester.locator('[data-av=workspaces]:visible').click();
    const memberDialog = requester.getByRole('dialog');
    await memberDialog.locator('[data-project-requests]').click();
    await memberDialog
      .locator('[data-request-row]')
      .filter({ hasText: withdrawable })
      .locator('[data-request-details]')
      .click();
    await expect(memberDialog.locator('button[value=withdraw]')).toBeVisible();
    await expect(memberDialog.locator('button[value=approve]')).toHaveCount(0);
    await memberDialog.locator('button[value=withdraw]').click();
    await expect(memberDialog.locator('[data-request-row]').filter({ hasText: withdrawable })).toBeVisible();
  } finally {
    await requester.close();
  }
});
