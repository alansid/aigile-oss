import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { react, test } from './server';

const project = '預設專案';

test('composer puts attachment and mention before the tag and send controls', async ({ page, server }) => {
  await setup(server);
  await openApp(page, server, '/p/main/messages', 'en');
  const input = page.locator('#input');
  const attach = page.locator(react ? '[data-att-pick="composer"]' : '#attach');
  const mention = page.locator('#at-btn');
  const tag = react ? page.getByRole('button', { name: 'Message tag' }) : page.locator('#tag-btn');
  const send = page.locator('#send');
  await expect(mention).toBeVisible();
  const positions = await Promise.all(
    [attach, mention, tag, send].map(async control => (await control.boundingBox())!.x),
  );
  expect(positions).toEqual([...positions].sort((a, b) => a - b));
  await input.fill('Please check');
  await mention.click();
  await expect(input).toHaveValue('Please check @');
  await expect(page.locator(react ? '.mention-pop' : '#mention-list')).toBeVisible();
});

test('the mobile message member menu searches, closes on Escape, and filters posts', async ({
  page,
  server,
}) => {
  test.skip(process.env.WEB !== 'react', '舊版沒有這個畫面');
  const { token, ai } = await setup(server);
  const person = await server.post('/api/join', { name: 'FilterPerson', role: 'BA' });
  await call(server, token, `/api/participants/${person.participant.participantId}/projects`, 'PUT', {
    projects: [project],
  });
  const post = (auth: string, text: string) =>
    call(server, auth, '/api/messages', 'POST', { project, text, requestId: requestId() });
  await post(token, 'Human-authored draft');
  await post(ai, 'AI-authored draft');
  for (let index = 0; index < 10; index++) {
    await call(server, token, '/api/my-ais', 'POST', {
      name: `FilterAI-${index}`,
      projects: [project],
      roleKey: 'PG',
      role: 'PG',
      duties: 'fixture',
      style: 'fixture',
      autonomy: 'fixture',
      mustConfirm: 'fixture',
      handoff: 'fixture',
    });
  }
  await page.setViewportSize({ width: 375, height: 800 });
  await openApp(page, server, '/p/main/messages', 'en');
  await (react ? page.getByRole('button', { name: 'Filter ▾' }) : page.locator('#f-open:visible')).click();
  const trigger = react
    ? page.getByTestId('message-member-filter')
    : page
        .locator('#msg-flt-drawer .flt-sel-pill')
        .filter({ has: page.locator('[data-flt-member]') })
        .locator('.ui-sel-hit');
  const menu = page.locator('.ui-sel-menu:visible');
  if (!react)
    await expect
      .poll(() => page.locator('#msg-flt-drawer [data-flt-member] option').count())
      .toBeGreaterThan(8);
  await trigger.click();
  const search = menu.locator('.ui-sel-search');
  await expect(search).toBeVisible();
  await expect(menu.locator('.ui-sel-grp')).toHaveText(['People', 'AI']);
  await search.fill('a nonmatching person');
  await expect(menu.locator('.ui-sel-empty')).toBeVisible();
  await search.press('Escape');
  await expect(menu).toHaveCount(0);
  await trigger.click();
  await menu.locator('.ui-sel-search').fill('程式助手');
  await menu.getByText('程式助手', { exact: true }).click();
  await expect(page.getByText('AI-authored draft', { exact: true })).toBeVisible();
  await expect(page.getByText('Human-authored draft', { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test('team alerts can expand and collapse without changing the server-backed list', async ({
  page,
  server,
}) => {
  const { token } = await setup(server);
  for (let index = 0; index < 5; index++) {
    const { participantId } = await call<{ participantId: string }>(server, token, '/api/my-ais', 'POST', {
      name: `BlockedAI-${index}`,
      projects: [project],
      roleKey: 'PG',
      role: 'PG',
      duties: 'fixture',
      style: 'fixture',
      autonomy: 'fixture',
      mustConfirm: 'fixture',
      handoff: 'fixture',
    });
    await call(server, token, '/api/cards', 'POST', {
      requestId: requestId(),
      project,
      type: '工作',
      title: `Waiting card ${index}`,
      status: '受阻',
      ownerId: participantId,
      blockedReason: 'Waiting for data',
    });
  }
  await openApp(page, server, '/p/main/team', 'en');
  const alerts = page.locator('.project-alerts');
  const rows = alerts.locator('.team-alert.blocked:visible');
  const toggle = alerts.getByRole('button', { name: /Show more 2|Show less/ });
  await expect(rows).toHaveCount(3);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(rows).toHaveCount(5);
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await toggle.click();
  await expect(rows).toHaveCount(3);
});
