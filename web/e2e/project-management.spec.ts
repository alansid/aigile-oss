import { expect, type Locator, type Page } from '@playwright/test';
import { call, openApp, sql } from './board-helpers';
import { test } from './server';

// 已經展開就不再點（點第二次會收起來）
async function openAdvanced(form: Locator) {
  const details = form.locator('details.np-adv');
  if (!(await details.evaluate((d: HTMLDetailsElement) => d.open)))
    await details.locator('> summary').click();
}

// 舊版用原生 <select>，React 版用網站統一的下拉：兩邊都能選到值
async function pickOption(page: Page, form: Locator, testId: string, legacy: string, value: string) {
  const custom = form.getByTestId(testId);
  if (await custom.count()) {
    await custom.click();
    await page.locator(`.ui-sel-pop .ui-sel-opt[data-value="${value}"]`).click();
  } else {
    await form.locator(legacy).selectOption(value);
  }
}
async function expectOption(form: Locator, testId: string, legacy: string, value: string) {
  const custom = form.getByTestId(testId);
  if (await custom.count()) await expect(custom).toHaveAttribute('data-value', value);
  else await expect(form.locator(legacy)).toHaveValue(value);
}

test('new project validates and persists repository details, and custom board columns can be reordered', async ({
  page,
  server,
}) => {
  const admin = await server.createAdmin();
  await openApp(page, server, '/hub');
  await page.locator('.hub-side [data-hub-newproj]').click();
  const form = page.locator('#np-form');
  const submit = page.locator('#np-form button[type=submit], button[form=np-form]');
  await form.locator('[name=name]').fill('Board QA project');
  await form.locator('details.np-adv > summary').click();
  await form.locator('[name=slug], #np-slug').fill('board-qa');
  await form.locator('[name=url]').fill('example.test/repo');
  await submit.click();
  await expect(page.getByRole('dialog')).toContainText('https://');

  await form.locator('[name=url]').fill('https://example.test/repo');
  await form.locator('[name=branch]').fill('trunk');
  await submit.click();
  type Project = { id: string; slug: string; repo?: { url?: string; branch?: string } };
  const project = async () =>
    (await call<{ items: Project[] }>(server, admin, '/api/projects')).items.find(p => p.slug === 'board-qa');
  await expect
    .poll(async () => (await project())?.repo)
    .toMatchObject({ url: 'https://example.test/repo', branch: 'trunk' });
  const id = (await project())!.id;

  await page.goto(server.url + '/p/board-qa/settings/basics');
  await page.locator('[data-project-columns]').click();
  const editor = page.getByRole('dialog');
  await editor.getByRole('button', { name: /新增欄位|Add column/ }).click();
  await editor.locator('form').getByRole('textbox').first().fill('Review queue');
  await editor.locator('form').evaluate((form: HTMLFormElement) => form.requestSubmit());

  type Status = { id: string; name: string };
  const statuses = async () =>
    (await call<{ items: Status[] }>(server, admin, `/api/projects/${id}/statuses`)).items;
  await expect.poll(async () => (await statuses()).at(-1)?.name).toBe('Review queue');
  const column = (await statuses()).at(-1)!;
  const row = editor
    .locator(`[data-sid="${column.id}"], .settings-detail`)
    .filter({ hasText: 'Review queue' });
  await row.getByRole('button', { name: /上移|Move up/ }).click();
  await editor.getByRole('button', { name: /儲存順序|Save order/ }).click();
  await expect.poll(async () => (await statuses()).at(-1)?.id).not.toBe(column.id);
});

test('workspace templates save visibility and board columns and apply them to new projects', async ({
  page,
  server,
}) => {
  const owner = await server.createAdmin();
  const templates = () =>
    call<{ items: { id: string; name: string }[] }>(server, owner, '/api/workspace/project-templates');
  await openApp(page, server, '/hub');
  const create = page.locator('.hub-side [data-hub-newproj]');
  const open = () => create.click();
  await open();
  const form = page.locator('#np-form');
  const dialog = page.getByRole('dialog');
  await openAdvanced(form);
  await form.locator('[data-template-name]').fill('Private review');
  await pickOption(page, form, 'np-visibility', '[data-template-visibility]', 'private');
  await form.locator('details:not(.np-adv) > summary').click();
  await form.locator('[data-template-add]').click();
  const column = form.locator('[data-template-rows] [data-column-row]').last();
  await column.locator('[name=columnName]').fill('Release review');
  await form.locator('[data-template-action=create]').click();
  await expect.poll(async () => (await templates()).items.map(item => item.name)).toContain('Private review');
  const template = (await templates()).items.find(item => item.name === 'Private review')!;

  await dialog.locator('.modal-x').click();
  await open();
  await openAdvanced(form); // 舊版的範本下拉在「進階」裡
  await pickOption(page, form, 'np-template', '[data-template]', template.id);
  await openAdvanced(form);
  await expectOption(form, 'np-visibility', '[data-template-visibility]', 'private');
  await form.locator('[name=name]').fill('Template project');
  await form.locator('[name=slug], #np-slug').fill('template-project');
  await page.locator('#np-form button[type=submit], button[form=np-form]').click();

  const created = async () =>
    (
      await call<{ items: { id: string; visibility: string; slug: string }[] }>(
        server,
        owner,
        '/api/projects',
      )
    ).items.find(p => p.slug === 'template-project');
  await expect.poll(async () => (await created())?.visibility).toBe('private');
  const { id } = (await created())!;
  const { items } = await call<{ items: { name: string }[] }>(server, owner, `/api/projects/${id}/statuses`);
  expect(items).toContainEqual(expect.objectContaining({ name: 'Release review' }));
});

test('management audit filters and paginates without duplicating rows', async ({ page, server }) => {
  const owner = await server.createAdmin();
  const { participantId } = await call<{ participantId: string }>(server, owner, '/api/me');
  const { id } = await call<{ id: string }>(server, owner, '/api/projects', 'POST', {
    name: 'Audit QA',
    slug: 'audit-qa',
  });
  const names = Array.from({ length: 52 }, (_, i) => `audit-${i}`);
  const fixture = [
    ...names.map(name => [participantId, name, '2026-01-15T12:00:00.000Z']),
    ['irrelevant-actor', 'wrong-actor', '2026-01-15T12:00:00.000Z'],
    [participantId, 'out-of-range', '2026-02-01T12:00:00.000Z'],
  ];
  const values = fixture.map(() => "(?, ?, 'status.update', ?, ?, ?)").join(',');
  sql(
    server,
    'INSERT INTO audit_log (workspace_id, project, action, actor_id, target_id, at) VALUES ' + values,
    ...fixture.flatMap(record => ['default', id, ...record]),
  );

  await openApp(page, server, '/admin/audit');
  await page.locator('[data-management-audit]').click();
  const dialog = page.getByRole('dialog');
  const form = dialog.locator('form');
  await form.locator('[name=project]').fill(id);
  await form.locator('[name=actorId]').fill(participantId);
  await form.locator('[name=action]').fill('status.update');
  await form.locator('[data-audit-date]').click();
  const dpPop = page.getByTestId('date-picker-popover');
  await expect(dpPop).toBeVisible();
  const jan10 = dpPop.locator('button[data-ymd="2026-01-10"]');
  for (let i = 0; i < 24 && (await jan10.count()) === 0; i += 1) {
    await dpPop.getByRole('button', { name: /上個月|Previous month/ }).click();
  }
  await jan10.click();
  await dpPop.locator('button[data-ymd="2026-01-20"]').click();
  await form.evaluate((element: HTMLFormElement) => element.requestSubmit());
  const rows = dialog.locator('[data-audit-list] .settings-detail');
  await expect(rows).toHaveCount(50);
  await expect(rows.first()).toContainText('audit-51');
  await dialog.locator('[data-audit-more]').click();
  await expect(rows).toHaveCount(52);
  expect(
    await rows
      .locator('span')
      .allTextContents()
      .then(text => text.map(row => row.trim().split(/\s+/).at(-1))),
  ).toEqual(names.reverse());

  await form.locator('[name=action]').fill('no-such-action');
  await form.evaluate((element: HTMLFormElement) => element.requestSubmit());
  await expect(rows).toHaveCount(0);
  await expect(dialog.locator('[data-audit-more]')).toBeHidden();
});

test('deleting a custom board column moves its cards to a column of the same category', async ({
  page,
  server,
}) => {
  const admin = await server.createAdmin();
  const created = await call<{ id: string }>(server, admin, '/api/projects', 'POST', {
    name: 'Board check',
    slug: 'board-check',
  });
  type Status = { id: string; name: string; category: string };
  const statusesPath = `/api/projects/${created.id}/statuses`;
  const statuses = async () => (await call<{ items: Status[] }>(server, admin, statusesPath)).items;
  await call(server, admin, statusesPath, 'POST', { name: 'Review queue', category: '進行中' });
  const column = (await statuses()).find(s => s.name === 'Review queue')!;
  const card = await call<{ cardId: string }>(server, admin, '/api/cards', 'POST', {
    project: created.id,
    title: 'Review item',
    requestId: 'board-audit-test',
    status: '進行中',
  });
  await call(server, admin, `/api/cards/${card.cardId}/board-status`, 'PUT', { statusId: column.id });
  expect((await call<{ statusId: string }>(server, admin, `/api/cards/${card.cardId}`)).statusId).toBe(
    column.id,
  );

  await openApp(page, server, '/p/board-check/settings/basics');
  await page.locator('[data-project-columns]').click();
  const editor = page.getByRole('dialog');
  const row = editor
    .locator(`[data-sid="${column.id}"], .settings-detail`)
    .filter({ hasText: 'Review queue' });
  await row.getByRole('button', { name: /刪除|Delete/ }).click();
  await editor.getByRole('button', { name: /確認刪除|Confirm deletion/ }).click();
  await expect.poll(async () => (await statuses()).some(s => s.id === column.id)).toBe(false);
  const moved = await call<{ statusId: string; status: string }>(server, admin, `/api/cards/${card.cardId}`);
  expect(moved.statusId).not.toBe(column.id);
  expect(moved.status).toBe('進行中');
});
