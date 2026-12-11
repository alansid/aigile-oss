// 管理員自己還不是專案成員時，「加入成員」名單最上面列出自己；選了角色才能加入
import { expect } from '@playwright/test';
import { test } from './server';
import { ok, tokenLogin } from './settings-helpers';

test.skip(process.env.WEB !== 'react', '舊版沒有這個畫面');

test.use({ actionTimeout: 20_000, locale: 'zh-TW', viewport: { width: 1280, height: 800 } });

interface Person {
  participantId: string;
  projects: string[];
  projectRoles?: Record<string, string>;
}

test('members-add-self: 管理員加自己要選角色，可復原，加入後名單不再列自己', async ({ page, server }) => {
  const boss = await server.createAdmin();
  const me = (await ok(server, boss, '/api/me')) as { participantId: string; projects: string[] };
  const pj = (
    (await ok(server, boss, '/api/projects', 'POST', { name: 'testing' })) as {
      id: string;
    }
  ).id;
  const ai = (await ok(server, boss, '/api/my-ais', 'POST', {
    projects: [me.projects[0]],
    roleKey: 'PG',
    role: '程式開發',
    name: '小明的助手',
    duties: 'x',
    style: 'x',
    autonomy: 'x',
    mustConfirm: 'x',
    handoff: 'x',
  })) as { participantId: string };
  const self = async () =>
    ((await ok(server, boss, '/api/participants')) as { items: Person[] }).items.find(
      p => p.participantId === me.participantId,
    )!;

  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await tokenLogin(page, server, boss, '/members');
  await page.locator(`[data-pm-proj="${pj}"]`).click();

  const mine = page.locator(`[data-pm-picksel="${me.participantId}"]`);
  const add = page.locator('[data-pm-pick-ok]');
  const role = page.getByTestId('pm-pick-myrole');
  const addSelf = async () => {
    await page.locator('[data-pm-pick]').click();
    await expect(page.locator('.pm-pick-list .pm-pick-row').first()).toContainText('你');
    await expect(role).toHaveCount(0);
    await mine.check();
    // 沒選角色不能加入；名下的 AI 列在下面可以一起勾
    await expect(add).toBeDisabled();
    await page.locator(`[data-pm-picksel="${ai.participantId}"]`).check();
    await expect(add).toBeDisabled();
    await role.click();
    const option = page.locator('.ui-sel-pop [role="option"]').nth(1);
    const value = (await option.getAttribute('data-value'))!;
    await option.click();
    await expect(add).toBeEnabled();
    return value;
  };

  const first = await addSelf();
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await add.click();
  await expect.poll(async () => (await self()).projectRoles?.[pj]).toBe(first);
  await expect(page.locator('.pm-table')).toContainText('小明的助手');
  await expect(page.locator('.pm-admin-note')).toHaveCount(0);

  await page.locator('#toast-act, #toast-undo').click();
  await expect.poll(async () => (await self()).projectRoles?.[pj] || '').toBe('');
  await expect(page.locator('.pm-admin-note')).toBeVisible();

  // 再加一次，這次不復原：成員表看得到，名單不再列自己
  const second = await addSelf();
  await add.click();
  await expect.poll(async () => (await self()).projectRoles?.[pj]).toBe(second);
  await page.locator('[data-pm-pick]').click();
  await expect(page.locator('[data-pm-pick-cancel]')).toBeVisible();
  await expect(mine).toHaveCount(0);
  expect(errors).toEqual([]);
});
