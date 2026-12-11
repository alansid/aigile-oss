import { expect } from '@playwright/test';
import { openApp, requestId } from './board-helpers';
import { admin, react, test, type Server } from './server';

async function scoped<T>(server: Server, token: string, workspace: string, path: string, body?: object) {
  const response = await fetch(server.url + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      'X-Aigile-Workspace': workspace,
      'Content-Type': 'application/json',
    },
    body: body && JSON.stringify(body),
  });
  expect(response.ok, `${path} returned ${response.status}`).toBe(true);
  return (await response.json()) as T;
}

test('switching workspaces replaces the project, board and message content', async ({ page, server }) => {
  test.setTimeout(60_000);
  await server.createAdmin();
  const { token } = await server.post('/api/auth/password', admin);
  await server.post('/api/auth/reauth', { password: admin.password }, token);
  const second = await scoped<{ id: string }>(server, token, 'default', '/api/workspaces', {
    name: '第二測試區',
  });
  const author = await server.post('/api/join', { name: '內容作者' });
  const { participantId } = await scoped<{ participantId: string }>(server, token, 'default', '/api/me');
  await scoped(server, token, second.id, `/api/workspaces/${second.id}/members`, {
    participantId: author.participant.participantId,
  });
  async function seed(workspace: string, name: string, slug: string) {
    const { id } = await scoped<{ id: string }>(server, token, workspace, '/api/projects', {
      name,
      slug,
      visibility: 'open',
    });
    const { cardId } = await scoped<{ cardId: string }>(server, token, workspace, '/api/cards', {
      project: id,
      title: `${name}工作卡`,
      status: '進行中',
      requestId: requestId(),
      ownerId: participantId,
    });
    await scoped(server, author.token, workspace, `/api/projects/${encodeURIComponent(id)}/join`, {});
    const decisionTitle = `${name}待決事項`;
    const { messageId } = await scoped<{ messageId: string }>(
      server,
      author.token,
      workspace,
      '/api/messages',
      {
        project: id,
        text: `[需確認] ${decisionTitle}`,
        requestId: requestId(),
        recipientIds: [participantId],
        replyFrom: [participantId],
      },
    );
    return { workspace, name, slug, cardId, messageId, decisionTitle, project: id };
  }
  const first = await seed('default', '主區專屬', 'first-nav');
  const other = await seed(second.id, '次區專屬', 'second-nav');
  const note = await scoped<{ messageId: string }>(server, author.token, first.workspace, '/api/messages', {
    project: first.project,
    text: '[通知] 尚未完成已讀',
    requestId: requestId(),
    recipientIds: [participantId],
  });
  const pending = () =>
    scoped<{ items: { messageId: string; notificationId: string }[] }>(
      server,
      token,
      first.workspace,
      '/api/notifications?status=pending',
    );
  const noteId = (await pending()).items.find(item => item.messageId === note.messageId)?.notificationId;
  expect(noteId).toBeTruthy();
  const ack = page.locator(`[data-note-ack="${noteId}"]`);
  await openApp(page, server);

  async function verify(current: typeof first, outside: typeof first) {
    await page.goto(server.url + '/hub');
    const projects = page.locator('#desktop-projects');
    await expect(projects).toContainText(current.name);
    await expect(projects).not.toContainText(outside.name);
    await page.goto(server.url + `/p/${current.slug}/work`);
    await page.locator('[data-view="B"]:visible').click();
    await expect(page.locator(`.bcol [data-card="${current.cardId}"]`)).toBeVisible();
    await expect(page.locator(`.bcol [data-card="${outside.cardId}"]`)).toHaveCount(0);
    await page.goto(server.url + `/p/${current.slug}/messages`);
    await expect(page.locator(`#msg-${current.messageId}`)).toBeVisible();
    await expect(page.locator(`#msg-${outside.messageId}`)).toHaveCount(0);
    await page
      .locator('.sidebar')
      .getByRole('button', { name: /要你處理|Needs (?:you|your attention)/ })
      .click();
    await expect(page).toHaveURL(url => url.pathname === `/p/${current.slug}/inbox`);
    if (react) {
      await expect(page.locator(`[data-response-item="message:${current.messageId}"]`)).toBeVisible();
      await expect(page.locator(`[data-response-item="message:${outside.messageId}"]`)).toHaveCount(0);
    } else {
      const inbox = page.locator('#page-work');
      await expect(inbox).toContainText(current.decisionTitle);
      await expect(inbox).not.toContainText(outside.decisionTitle);
    }
  }
  async function switchTo(workspace: string) {
    await page.locator('.topbar .av-btn:visible').first().click();
    await page.locator('[data-av="workspaces"]:visible').click();
    if (react) {
      await page.getByRole('button', { name: /^目前工作區/ }).click();
      await page.locator(`[role="option"][data-value="${workspace}"]`).click();
    }
    await page.locator(`[data-switch-workspace="${workspace}"]`).click();
    await expect
      .poll(() => page.evaluate(() => sessionStorage.getItem('aigile-workspace') || 'default'))
      .toBe(workspace);
    await expect(page.locator('[data-switch-workspace]:visible')).toHaveCount(0);
  }
  await verify(first, other);
  if (react) await page.getByRole('button', { name: /^通知 \d+/ }).click();
  await page.evaluate(() => {
    const fetchOriginal = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (new URL(url, location.origin).pathname === '/api/notifications/ack') {
        document.documentElement.dataset.ackInFlight = 'true';
        return new Promise<Response>(() => {});
      }
      return fetchOriginal(input, init);
    };
  });
  await ack.click({ timeout: 8000 });
  await expect(page.locator('html')).toHaveAttribute('data-ack-in-flight', 'true');
  if (react) await page.getByRole('dialog').getByRole('button', { name: '關閉', exact: true }).click();
  await switchTo(other.workspace);
  await verify(other, first);
  if (react) {
    // Reload the secondary inbox while the initial workspace ACK never completed.
    await page.reload();
    await expect(page.locator(`[data-response-item="message:${other.messageId}"]`)).toBeVisible();
    await expect(page.locator(`[data-response-item="message:${first.messageId}"]`)).toHaveCount(0);
  }
  await expect(ack).toHaveCount(0);
  await switchTo(first.workspace);
  await verify(first, other);
  if (react) await page.getByRole('button', { name: /^通知 \d+/ }).click();
  await expect(ack).toBeVisible();
  await ack.click();
  await expect
    .poll(async () => (await pending()).items.some(item => item.notificationId === noteId))
    .toBe(false);
});

test('hub sidebar opens the real join and new project dialogs', async ({ page, server }) => {
  await server.createAdmin();
  await openApp(page, server, '/hub');
  const sidebar = page.locator('.hub-side');
  await sidebar.locator('[data-join-open]').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.locator('.modal-x').click();
  await sidebar.locator('[data-hub-newproj]').click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox').first()).toBeVisible();
});
