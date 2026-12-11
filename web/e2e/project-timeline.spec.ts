import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';
import { call, sql } from './board-helpers';
import { noHScroll, request, tokenLogin } from './settings-helpers';
import { test } from './server';

test('timeline shows releases and submission waits, exports PNG, and is desktop-only in the installed app', async ({
  page,
  server,
}) => {
  const token = await server.createAdmin();
  const me = await call(server, token, '/api/me');
  const project = '預設專案';
  const create = (title: string, parent?: string) =>
    call(server, token, '/api/cards', 'POST', { title, project, parent, type: '工作', requestId: title });
  const release = await create('2.0.11');
  const child = await create('已提交子卡', release.cardId);
  const open = await create('正在開發的卡');
  const seq = (card: { legacyId: string }) => Number(card.legacyId.slice(2)) - 100;
  const at = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3600_000).toISOString();
  sql(
    server,
    "UPDATE cards SET created_at = ?, done_at = ?, done_by = ?, status = '已完成' WHERE seq = ?",
    at(80),
    at(10),
    me.participantId,
    seq(release),
  );
  sql(
    server,
    "UPDATE cards SET created_at = ?, status = '已完成', done_at = ?, done_by = ? WHERE seq = ?",
    at(77),
    at(10),
    me.participantId,
    seq(child),
  );
  sql(server, "UPDATE cards SET created_at = ?, status = '進行中' WHERE seq = ?", at(56), seq(open));
  const steps = [
    { id: 'build', action: 'develop' },
    { id: 'commit', action: 'commit' },
  ];
  sql(
    server,
    'INSERT INTO card_flows (card_seq, flow_id, revision, snapshot, set_by, at) VALUES (?, ?, 1, ?, ?, ?)',
    seq(child),
    'test',
    JSON.stringify({ steps }),
    me.participantId,
    at(77),
  );
  for (const [index, step] of steps.entries()) {
    sql(
      server,
      "INSERT INTO card_steps (card_seq, flow_id, step_id, status, revision, by_id, at) VALUES (?, 'test', ?, 'done', 1, ?, ?)",
      seq(child),
      step.id,
      me.participantId,
      at(39 - index),
    );
  }
  const endpoint = `/api/projects/${encodeURIComponent(project)}/timeline?from=${at(96)}&to=${at(-1)}`;
  const data = await call(server, token, endpoint);
  expect(data.items.find((card: { id: string }) => card.id === child.cardId)).toMatchObject({
    parentId: release.cardId,
    submittedAt: expect.any(String),
    developer: me.name,
  });
  const outside = await server.post('/api/join', { name: '時程外部成員', role: 'QA' });
  expect((await request(server, outside.token, endpoint)).status).toBe(404);

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'zh'));
  await tokenLogin(page, server, token, '/p/main/work');
  await page.getByTestId('nav-timeline').click();
  const chart = page.getByTestId('timeline-page');
  await expect(chart.getByRole('button', { name: /正在開發的卡/ })).toBeVisible();
  await expect(chart.getByText('2.0.11', { exact: true })).toBeVisible();
  expect(await noHScroll(page)).toBe(true);
  await chart.getByRole('button', { name: '展開子卡' }).click();
  await expect(chart.getByRole('button', { name: /已提交子卡/ })).toBeVisible();
  await expect(chart.locator('[stroke-dasharray="4 3"]')).toHaveCount(2);
  if (process.env.PLAT824_SHOTS) {
    await page.screenshot({
      path: path.join(process.env.PLAT824_SHOTS, 'after.png'),
      animations: 'disabled',
    });
  }
  const download = page.waitForEvent('download');
  await chart.getByRole('button', { name: '匯出圖片' }).click();
  const artifact = await download;
  expect(artifact.suggestedFilename()).toMatch(/\.png$/);
  const bytes = await readFile((await artifact.path())!);
  expect(bytes.subarray(1, 4).toString()).toBe('PNG');
  expect(bytes.readUInt32BE(16)).toBeGreaterThan(1280);
  await chart.getByRole('checkbox', { name: '只看母卡' }).check();
  await expect(chart.getByRole('button', { name: /已提交子卡/ })).toHaveCount(0);
  await page.goto(server.url + '/cards?app=1');
  const timelineTab = page.getByRole('button', { name: '時程', exact: true });
  await expect(timelineTab).toBeVisible();
  const tabLayout = () =>
    timelineTab.evaluate(tab => {
      const label = document.createRange();
      label.selectNodeContents(tab);
      const bounds = tab.getBoundingClientRect();
      const board = tab.previousElementSibling!.getBoundingClientRect();
      const lines = [...label.getClientRects()];
      return {
        lineCount: lines.length,
        fits: lines.every(line => line.left >= bounds.left && line.right <= bounds.right),
        alongsideBoard: Math.abs(bounds.top - board.top) <= 1 && bounds.left >= board.right - 1,
      };
    });
  const inlineTab = { lineCount: 1, fits: true, alongsideBoard: true };
  expect(await tabLayout()).toEqual(inlineTab);
  await timelineTab.click();
  await expect(chart.getByRole('combobox', { name: '專案' })).toBeVisible();
  await expect(chart.getByRole('button', { name: /正在開發的卡/ })).toBeVisible();
  expect(await tabLayout()).toEqual(inlineTab);
  expect(await noHScroll(page)).toBe(true);
  if (process.env.PLAT824_SHOTS) {
    await page.screenshot({
      path: path.join(process.env.PLAT824_SHOTS, 'desktop-app.png'),
      animations: 'disabled',
    });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: '時程', exact: true })).toHaveCount(0);
});
