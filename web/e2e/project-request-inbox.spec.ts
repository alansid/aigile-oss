import { expect, type Page } from '@playwright/test';
import { call, sql } from './board-helpers';
import { tokenLogin } from './settings-helpers';
import { admin, test } from './server';

const path = '/api/project-creation-requests';
const pending = path + '?scope=review&state=pending&limit=50';

async function holdReviewPage(page: Page, next: boolean) {
  let release: () => void = () => {};
  let capture: (status: number) => void = () => {};
  let finish: () => void = () => {};
  const hold = new Promise<void>(resolve => {
    release = resolve;
  });
  const delivered = new Promise<void>(resolve => {
    finish = resolve;
  });
  const captured = new Promise<number>(resolve => {
    capture = resolve;
  });
  await page.route(
    url =>
      url.pathname === path &&
      url.searchParams.get('scope') === 'review' &&
      url.searchParams.has('cursor') === next,
    async route => {
      const response = await route.fetch();
      capture(response.status());
      await hold;
      await route.fulfill({ response }).catch(() => {});
      finish();
    },
    { times: 1 },
  );
  const flush = async () => {
    release();
    await delivered;
    await page.evaluate(
      () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    );
  };
  return { captured, release, flush };
}

test('live project requests preserve an in-flight next page and server totals', async ({ page, server }) => {
  test.setTimeout(90_000);
  await server.createAdmin();
  const { token: owner } = await server.post('/api/auth/password', admin);
  await server.post('/api/auth/reauth', { password: admin.password }, owner);
  const reviewer = await server.post('/api/join', { name: 'Reviewer' });
  const author = await server.post('/api/join', { name: 'Applicant' });
  const reviewerId = reviewer.participant.participantId;
  await call(server, owner, `/api/participants/${reviewerId}/workspace-role`, 'PUT', { role: 'admin' });
  await call(server, owner, '/api/workspace/settings', 'PUT', { createProjects: 'approval' });
  const project = await call<{ id: string }>(server, owner, '/api/projects', 'POST', {
    name: 'ReviewProject',
    slug: 'review-project',
  });
  await call(server, owner, `/api/projects/${project.id}/members`, 'POST', {
    participantIds: [reviewerId],
    role: 'member',
  });
  const names = Array.from({ length: 51 }, (_, i) => 'seed-' + String(i).padStart(2, '0'));
  const values = names.map(() => "(?, 'default', ?, ?, ?, 'test', '{}', ?)").join(',');
  sql(
    server,
    'INSERT INTO project_creation_requests (id,workspace_id,requester_id,request_id,name,reason,spec,created_at) VALUES ' +
      values,
    ...names.flatMap((name, i) => [
      'pcr_' + name,
      author.participant.participantId,
      name,
      name,
      new Date(Date.UTC(2025, 0, 1, 0, i)).toISOString(),
    ]),
  );

  await tokenLogin(page, server, reviewer.token, '/hub');
  await page.locator('.sidebar [data-hub-todo-open]:visible').click();
  await expect(page.locator('[data-request-total]')).toHaveText('51');
  await page.goto(server.url + '/p/review-project/inbox');
  const panel = page.locator('[data-request-inbox]');
  const total = panel.locator('[data-request-total]');
  const rows = panel.locator('[data-review-request]');
  await expect(total).toHaveText('51');
  await expect(rows).toHaveCount(50);

  const nextPage = await holdReviewPage(page, true);
  await panel.locator('[data-request-more]').click();
  try {
    expect(await nextPage.captured).toBe(200);
    const extra = await call<{ id: string }>(server, author.token, path, 'POST', {
      name: 'Live extra',
      requestId: 'live-extra',
      reason: 'Review this',
    });
    expect((await call<{ pendingTotal: number }>(server, reviewer.token, pending)).pendingTotal).toBe(52);
    await expect(total).toHaveText('52', { timeout: 20000 });
    nextPage.release();
    await expect(rows).toHaveCount(52);
    const loaded = await rows.evaluateAll(elements =>
      elements.map(element => element.getAttribute('data-review-request')),
    );
    expect(new Set(loaded).size).toBe(52);
    expect(loaded).toContain(extra.id);
    expect(loaded).toContain('pcr_seed-00');

    await call(server, author.token, `${path}/${extra.id}/withdraw`, 'POST', {});
    await expect(total).toHaveText('51', { timeout: 20000 });
    await expect(rows).toHaveCount(51);
    expect((await call<{ pendingTotal: number }>(server, reviewer.token, pending)).pendingTotal).toBe(51);
  } finally {
    nextPage.release();
  }

  const setRole = (role: 'admin' | 'member') =>
    call(server, owner, `/api/participants/${reviewerId}/workspace-role`, 'PUT', { role });
  const staleSuccess = await holdReviewPage(page, false);
  const late = await call<{ id: string }>(server, author.token, path, 'POST', {
    name: 'Held request',
    requestId: 'held-request',
  });
  try {
    expect(await staleSuccess.captured).toBe(200);
    await setRole('member');
    await expect(panel).toHaveCount(0, { timeout: 20000 });
    await staleSuccess.flush();
    await expect(panel).toHaveCount(0);
  } finally {
    staleSuccess.release();
  }
  await setRole('admin');
  await expect(total).toHaveText('52', { timeout: 20000 });

  const staleForbidden = await holdReviewPage(page, false);
  try {
    await setRole('member');
    expect(await staleForbidden.captured).toBe(403);
    const refreshed = page.waitForResponse(response => {
      const u = new URL(response.url());
      return (
        u.pathname === path &&
        u.searchParams.get('scope') === 'review' &&
        !u.searchParams.has('cursor') &&
        response.ok()
      );
    });
    await setRole('admin');
    await refreshed;
    await expect(total).toHaveText('52', { timeout: 20000 });
    await staleForbidden.flush();
    await expect(total).toHaveText('52');
  } finally {
    staleForbidden.release();
  }
  await call(server, author.token, `${path}/${late.id}/withdraw`, 'POST', {});
  await expect(total).toHaveText('51', { timeout: 20000 });

  const history = await call<{ id: string }>(server, author.token, path, 'POST', {
    name: 'History request',
    requestId: 'history-request',
  });
  await tokenLogin(page, server, author.token, '/hub');
  await page.locator('.topbar .av-btn:visible').first().click();
  await page.locator('[data-av=workspaces]:visible').click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('[data-project-requests]').click();
  const entry = dialog.locator('[data-request-row]').filter({ hasText: 'History request' });
  await expect(entry).toContainText(/pending|待審核/);
  await call(server, owner, `${path}/${history.id}/reject`, 'POST', { reason: 'More details needed.' });
  await expect(entry).toContainText(/rejected|已拒絕/, { timeout: 20000 });
  expect((await call<{ status: string }>(server, author.token, `${path}/${history.id}`)).status).toBe(
    'rejected',
  );

  await tokenLogin(page, server, reviewer.token, '/p/review-project/inbox');
  await expect(total).toHaveText('51');
  await call(server, owner, '/api/workspace/settings', 'PUT', { createProjects: 'admins' });
  await expect(panel).toHaveCount(0, { timeout: 20000 });
  expect((await call<{ pendingTotal: number }>(server, reviewer.token, pending)).pendingTotal).toBe(0);
});
