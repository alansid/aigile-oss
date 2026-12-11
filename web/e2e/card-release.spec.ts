import path from 'node:path';
import { expect } from '@playwright/test';
import { call } from './board-helpers';
import { noHScroll, request, tokenLogin } from './settings-helpers';
import { test } from './server';

test('target release is independent of feature family and bulk scheduling is explicit', async ({
  page,
  server,
}) => {
  const token = await server.createAdmin();
  const project = '預設專案';
  const create = (title: string, parent?: string) =>
    call(server, token, '/api/cards', 'POST', { title, project, parent, type: '工作', requestId: title });
  const read = (id: string) => call(server, token, `/api/cards/${id}`);
  const mark = (id: string, version: number) =>
    call(server, token, `/api/cards/${id}/release`, 'PUT', { version, isRelease: true });
  const release = await create('2.0.13');
  const next = await create('2.0.14');
  await mark(release.cardId, release.version);
  await mark(next.cardId, next.version);
  const feature = await create('專案甘特圖');
  const child = await create('改善版本標籤', feature.cardId);
  const early = await create('匯出方式');
  const close = await read(early.cardId);
  await call(server, token, `/api/cards/${early.cardId}`, 'PATCH', {
    status: '已完成',
    version: close.version,
  });
  const ordinary = await create('2.0.15');
  const childUrl = `/api/cards/${child.cardId}/release`;
  const setRelease = (id: string, version: number, releaseCardId: string | null) =>
    call(server, token, `/api/cards/${id}/release`, 'PUT', { version, releaseCardId });

  const person = await server.post('/api/join', { name: '其他工作區成員', role: 'QA' });
  const denied = await request(server, person.token, childUrl, 'PUT', {
    version: child.version,
    releaseCardId: release.cardId,
  });
  expect(denied.status).toBe(403);
  const invalid = await request(server, token, childUrl, 'PUT', {
    version: child.version,
    releaseCardId: ordinary.cardId,
  });
  expect(invalid.status).toBe(400);

  await setRelease(feature.cardId, (await read(feature.cardId)).version, release.cardId);
  expect((await read(child.cardId)).release).toBeNull();
  const group = await call(server, token, `/api/cards/${feature.cardId}/release-group`, 'POST', {
    version: (await read(feature.cardId)).version,
  });
  expect(group).toEqual({ updated: 1 });
  expect(await read(child.cardId)).toMatchObject({
    parent: { cardId: feature.cardId },
    release: { cardId: release.cardId },
  });
  const stale = await request(server, token, childUrl, 'PUT', {
    version: child.version,
    releaseCardId: next.cardId,
  });
  expect(stale.status).toBe(409);
  await setRelease(early.cardId, (await read(early.cardId)).version, release.cardId);
  expect((await read(release.cardId)).releaseContents).toMatchObject({ total: 3, completed: 1 });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'zh'));
  await tokenLogin(page, server, token, '/p/main/work');
  await page.locator(`[data-card="${child.cardId}"]:visible`).first().click();
  const section = page.getByRole('region', { name: '上線版本' });
  await expect(section.getByRole('button', { name: /2\.0\.13/ })).toBeVisible();
  await expect(page.locator('[data-card-parent]')).toContainText('專案甘特圖');
  if (process.env.PLAT839_SHOTS) {
    await page.screenshot({
      path: path.join(process.env.PLAT839_SHOTS, 'card-after.png'),
      animations: 'disabled',
    });
  }

  await section.getByRole('button', { name: /2\.0\.13/ }).click();
  await expect(section.getByText('版本卡', { exact: true })).toBeVisible();
  await expect(section.getByText('完成 1 / 3 張')).toBeVisible();
  await expect(section.getByRole('button', { name: /專案甘特圖/ }).first()).toBeVisible();
  await expect(section.getByText('沒有母卡')).toBeVisible();
  await expect(section.getByLabel('分組完成數')).toHaveText(['0/1', '1/2']);
  expect(await noHScroll(page)).toBe(true);
  if (process.env.PLAT839_SHOTS) {
    await page.screenshot({
      path: path.join(process.env.PLAT839_SHOTS, 'release-after.png'),
      animations: 'disabled',
    });
  }

  await section.getByRole('button', { name: /改善版本標籤/ }).click();
  await section.getByRole('button', { name: '選版本…' }).click();
  await section.getByRole('combobox', { name: '選擇上線版本' }).selectOption(next.cardId);
  await expect(section.getByRole('button', { name: /2\.0\.14/ })).toBeVisible();
  expect(await read(child.cardId)).toMatchObject({
    parent: { cardId: feature.cardId },
    release: { cardId: next.cardId },
    log: expect.arrayContaining([expect.objectContaining({ text: `上線版本改為 ${next.cardId}` })]),
  });
});
