// 原 scripts/old-computers-ui-test.js：同名同系統重複配對的電腦
// 「哪台電腦」把舊的放下面、資料夾只列選到的那台；「我的電腦」一次移除舊的，按下去前剛上線的不移除
import { expect, type Page } from '@playwright/test';
import { sql } from './board-helpers';
import { test, type Server } from './server';
import { ok, tokenLogin } from './settings-helpers';

const DAY = 86_400_000;

async function seed(server: Server) {
  const owner = await server.createAdmin();
  const newAi = (name: string) =>
    ok(server, owner, '/api/my-ais', 'POST', {
      projects: ['預設專案'],
      roleKey: 'PG',
      role: 'PG',
      name,
      duties: 't',
      style: 't',
      autonomy: 't',
      mustConfirm: 't',
      handoff: 't',
    });
  const ai = await newAi('DemoOne');
  const ai2 = await newAi('DemoTwo');
  const pair = async (name: string, workspace: string) => {
    const { otp } = await ok(server, owner, '/api/launcher/otp', 'POST');
    return ok(server, null, '/api/launcher/pair', 'POST', {
      otp,
      name,
      platform: 'win32',
      workspace,
      capabilities: ['local-consent-v1'],
    });
  };
  const old1 = await pair('DESKTOP-A', 'D:/old/one');
  const old2 = await pair('DESKTOP-A', 'D:/old/two');
  const office = await pair('OFFICE-B', 'D:/office');
  const now = await pair('DESKTOP-A', 'D:/now/work');
  const seen = (id: string, ago: number) =>
    sql(server, 'UPDATE launchers SET last_seen_at = ? WHERE id = ?', Date.now() - ago, id);
  seen(old1.launcherId, 6 * DAY);
  seen(old2.launcherId, 4 * DAY);
  seen(office.launcherId, 3 * DAY);
  const online = (token: string) => ok(server, token, '/api/launcher/poll');
  await online(now.token);
  return { owner, ai, ai2, old1, old2, office, now, seen, online };
}

const launchers = async (server: Server, token: string) =>
  (await ok(server, token, '/api/launcher')).launchers as { id: string; online: boolean }[];

async function openRemoveOld(page: Page) {
  await page.locator('.ma-devices').getByRole('button', { name: '管理' }).click();
  await page.locator('.ma-old > summary').click();
  await page.getByRole('button', { name: '移除舊的電腦…' }).click();
  await expect(page.locator('.ma-old-row')).toHaveCount(2);
}

test('「哪台電腦」：同名舊登記排在下面，資料夾跟著選到的電腦', async ({ page, server }) => {
  const s = await seed(server);
  await tokenLogin(page, server, s.owner, '/my-ai');
  await page.locator(`[data-ma="${s.ai.participantId}"] .ma-more`).click();
  await page.locator('[data-act="local-change"]').click();
  const device = page.getByTestId('launch-device');
  const folder = page.getByTestId('launch-folder');
  await expect(device).toContainText('DESKTOP-A');
  await expect(folder).toContainText('work');
  await device.click();
  await expect(page.locator('.ui-sel-grp')).toContainText('舊的電腦');
  const values = await page
    .getByRole('option')
    .evaluateAll(list => list.map(el => (el as HTMLElement).dataset.value));
  expect(values).toEqual([s.now.launcherId, s.office.launcherId, '', s.old2.launcherId, s.old1.launcherId]);
  await expect(page.getByRole('option', { name: /OFFICE-B/ })).toContainText('最後在線');
  await page.getByRole('option', { name: /OFFICE-B/ }).click();
  await expect(folder).toContainText('office');
  await folder.click();
  await expect(page.getByRole('option')).toHaveCount(1);
});

test('我的電腦：舊的收合；一次移除先列清單，沒勾的和剛上線的留著', async ({ page, server }) => {
  const s = await seed(server);
  await tokenLogin(page, server, s.owner, '/my-ai');
  await page.locator('.ma-devices').getByRole('button', { name: '管理' }).click();
  await expect(page.locator('.ma-old > summary')).toContainText('舊的電腦（2）');
  await expect(page.locator('.ma-old')).not.toHaveAttribute('open', '');
  await page.locator('.ma-old > summary').click();
  await page.getByRole('button', { name: '移除舊的電腦…' }).click();
  const rows = page.locator('.ma-old-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: '資料夾 two' })).toContainText('沒有 AI 在用');
  await page.locator('.ma-remove-old').getByRole('button', { name: '取消' }).click();
  expect(await launchers(server, s.owner)).toHaveLength(4);

  // 綁著 AI 的預設不勾、寫明是哪一隻
  sql(
    server,
    'INSERT INTO launcher_regs (launcher_id, ai_id, agent, folder, tool, updated_at) VALUES (?,?,?,?,?,?)',
    s.old1.launcherId,
    s.ai2.participantId,
    'A',
    'D:/old/one',
    'claude',
    Date.now(),
  );
  await page.reload();
  await openRemoveOld(page);
  const bound = rows.filter({ hasText: '還有 AI 綁在這台：DemoTwo' });
  await expect(bound.locator('input')).not.toBeChecked();

  // 勾 old1、不勾 old2；按下去前 old1 剛上線 → 兩台都留著
  await bound.locator('input').check();
  await rows.filter({ hasText: '資料夾 two' }).locator('input').uncheck();
  await s.online(s.old1.token);
  await page.locator('.ma-remove-old').getByRole('button', { name: '移除 1 台' }).click();
  await expect(page.locator('.ma-remove-old')).toHaveCount(0);
  expect(await launchers(server, s.owner)).toHaveLength(4);

  // old1 又離線 → 兩台舊的都移除，在線的和另一台留著
  s.seen(s.old1.launcherId, 6 * DAY);
  await s.online(s.now.token);
  sql(server, 'DELETE FROM launcher_regs WHERE launcher_id = ?', s.old1.launcherId);
  await page.reload();
  await openRemoveOld(page);
  await page.locator('.ma-remove-old').getByRole('button', { name: '移除 2 台' }).click();
  await expect(page.locator('.ma-remove-old')).toHaveCount(0);
  const left = await launchers(server, s.owner);
  expect(left.map(c => c.id).sort()).toEqual([s.now.launcherId, s.office.launcherId].sort());
  expect(left.find(c => c.id === s.now.launcherId)?.online).toBe(true);
  await expect(page.locator('.ma-old')).toHaveCount(0);
});
