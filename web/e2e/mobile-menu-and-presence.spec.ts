// 手機「選單」抽屜專案多時要能捲；側欄不把 Token 過期的 AI 算成待命
import { expect } from '@playwright/test';
import { sql } from './board-helpers';
import { react, test } from './server';
import { ok, tokenLogin } from './settings-helpers';
import { aiToken, join, makeAi } from './skill-helpers';

test.skip(!react, '只在 React 畫面');

test('手機選單：30 個專案捲得到最後一個', async ({ page, server }) => {
  const user = await ok(server, null, '/api/join', 'POST', { name: 'Alex', role: 'PG' });
  for (let i = 1; i <= 30; i++)
    await ok(server, user.token, '/api/projects', 'POST', {
      name: i === 30 ? 'qqq' : `Project ${String(i).padStart(2, '0')}`,
    });
  await page.setViewportSize({ width: 375, height: 700 });
  await tokenLogin(page, server, user.token);
  await page.locator('#menu-btn').click();
  const sheet = page.locator('.react-mobile-sheet');
  const last = sheet.getByRole('button', { name: 'qqq', exact: true });
  await expect(last).toBeAttached();
  await expect(last).not.toBeInViewport();
  // 用滑輪捲（click 自己的捲動連 overflow:hidden 都捲得動，測不出來）
  await sheet.hover();
  await expect(async () => {
    await page.mouse.wheel(0, 800);
    await expect(last).toBeInViewport({ ratio: 1, timeout: 200 });
  }).toPass();
  await last.click();
  await expect(page).toHaveURL(/\/p\//);
});

test('側欄：Token 過期的 AI 不算待命，另外寫出過期', async ({ page, server }) => {
  const boss = await join(server, '林志明');
  const expired = await makeAi(server, boss.token, '過期一號');
  const fine = await makeAi(server, boss.token, '正常二號');
  await ok(server, aiToken(server, fine), '/api/me');
  const now = Date.now();
  sql(
    server,
    'UPDATE participants SET token_expires_at = ?, last_seen_at = ?, standby_at = ? WHERE id = ?',
    now - 60_000,
    now,
    now,
    expired,
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await tokenLogin(page, server, boss.token);
  const presence = page.locator('.sb-presence-text').first();
  await expect(presence).toContainText('1 待命');
  await expect(presence).toContainText('1 Token 過期');
});
