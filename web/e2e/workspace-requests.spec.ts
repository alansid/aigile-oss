import { expect } from '@playwright/test';
import { call, openApp, requestId } from './board-helpers';
import { admin, passwordLogin, react, test } from './server';
import { tokenLogin } from './settings-helpers';

test('project requests appear live and only the workspace administrator can approve', async ({
  browser,
  page,
  server,
}) => {
  test.setTimeout(60_000);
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
    await expect(memberDialog.locator('[data-request-row]').filter({ hasText: withdrawable })).toContainText(
      '已撤回',
    );
    const rejectedName = 'Rejected QA sandbox';
    const rejected = await call(server, member, '/api/project-creation-requests', 'POST', {
      name: rejectedName,
      reason: 'Needs review',
      requestId: requestId(),
    });
    const delayedName = 'Delayed QA sandbox';
    const delayed = !react
      ? await call(server, member, '/api/project-creation-requests', 'POST', {
          name: delayedName,
          reason: 'Needs review',
          requestId: requestId(),
        })
      : undefined;
    await page.goto(server.url + '/hub');
    await page.locator('.topbar .av-btn:visible').first().click();
    await page.locator('[data-av=workspaces]:visible').click();
    await reviewer.locator('[data-project-requests]').click();
    const rejectedRow = reviewer.locator('[data-request-row]').filter({ hasText: rejectedName });
    if (delayed) {
      const url = '**/api/project-creation-requests/' + delayed.id;
      let release = () => {};
      const held = new Promise<void>(resolve => {
        release = resolve;
      });
      await page.route(
        url,
        async route => {
          const response = await route.fetch();
          await held;
          await route.fulfill({ response });
        },
        { times: 1 },
      );
      const outgoing = page.waitForRequest(url);
      const incoming = page.waitForResponse(url);
      try {
        await reviewer
          .locator('[data-request-row]')
          .filter({ hasText: delayedName })
          .locator('[data-request-details]')
          .click();
        await outgoing;
        await rejectedRow.locator('[data-request-details]').click();
        await expect(reviewer.locator('button[value=reject]')).toBeVisible();
        release();
        await incoming;
        await expect(reviewer.getByRole('heading', { name: rejectedName, exact: true })).toBeVisible();
      } finally {
        release();
      }
    } else {
      await rejectedRow.locator('[data-request-details]').click();
    }

    await reviewer.locator('textarea').fill('Use the existing project.');
    const submission = page.waitForResponse(
      response =>
        response.url().endsWith('/api/project-creation-requests/' + rejected.id + '/reject') && response.ok(),
    );
    let rejects = 0;
    page.on('request', request => {
      if (
        request.method() === 'POST' &&
        request.url().endsWith('/api/project-creation-requests/' + rejected.id + '/reject')
      ) {
        rejects++;
      }
    });
    await reviewer.locator('button[value=reject]').evaluate(button => {
      const target = button as HTMLButtonElement;
      target.click();
      target.click();
    });
    await submission;
    await expect(rejectedRow).toContainText('已拒絕');
    expect(rejects).toBe(1);
  } finally {
    await requester.close();
  }
});

test('workspace creation requires reauth and policies stay isolated by workspace', async ({
  page,
  server,
}) => {
  test.setTimeout(60_000);
  const owner = await server.createAdmin();
  const original = await call(server, owner, '/api/workspace/settings');
  const member = await server.post('/api/join', { name: '次區申請者' });
  await openApp(page, server, '/hub');
  const open = async () => {
    await page.locator('.topbar .av-btn:visible').first().click();
    await page.locator('[data-av=workspaces]:visible').click();
    return page.getByRole('dialog');
  };
  let dialog = await open();
  await dialog.getByLabel('新工作區名稱').fill('隔離政策工作區');
  await dialog.getByRole('button', { name: '建立工作區', exact: true }).click();
  const password = page.locator('#device-reauth input[type=password]');
  await expect(password).toBeVisible();
  await password.fill(admin.password);
  await password.press('Enter');
  const entry = dialog.locator('.settings-detail').filter({ hasText: '隔離政策工作區' });
  const switcher = entry.getByRole('button', { name: '切換' });
  await expect(switcher).toBeVisible();
  const id = await switcher.getAttribute('data-switch-workspace');
  expect(id).toBeTruthy();
  await switcher.click();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('aigile-workspace'))).toBe(id);

  dialog = await open();
  await dialog.getByLabel('成員 ID').fill(member.participant.participantId);
  await dialog.getByRole('button', { name: '加入工作區成員', exact: true }).click();
  await expect(page.locator('#toast')).toContainText('已加入工作區');
  for (const [value, label] of [
    ['members', '成員可建立'],
    ['admins', '僅管理員'],
    ['approval', '成員需申請'],
  ]) {
    const saved = page.waitForResponse(
      response =>
        response.url().endsWith('/api/workspace/settings') &&
        response.request().method() === 'PUT' &&
        response.ok(),
    );
    if (react) {
      await dialog.getByRole('button', { name: /^建案政策/ }).click();
      await page.getByRole('option', { name: label, exact: true }).click();
      await expect(dialog.getByRole('button', { name: /^建案政策/ })).toContainText(label);
    } else {
      const select = dialog.locator('[data-create-policy]');
      await select.selectOption(value);
      await expect(select).toBeEnabled();
      await expect(select).toHaveValue(value);
    }
    expect((await saved).request().postDataJSON()).toMatchObject({ createProjects: value });
  }
  expect((await call(server, owner, '/api/workspace/settings')).createProjects).toBe(original.createProjects);

  await tokenLogin(page, server, member.token, '/hub');
  dialog = await open();
  const memberSwitch = dialog.locator('[data-switch-workspace="' + id + '"]');
  if (await memberSwitch.isVisible()) {
    await memberSwitch.click();
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('aigile-workspace'))).toBe(id);
    dialog = await open();
  }
  await expect(dialog.getByRole('button', { name: '申請建立專案' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '加入工作區成員' })).toHaveCount(0);
  const policy = react
    ? dialog.getByRole('button', { name: /^建案政策/ })
    : dialog.locator('[data-create-policy]');
  await expect(policy).toBeDisabled();
});
