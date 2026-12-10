// 原 scripts/sync-feedback-ui-test.js：按「全部同步」要看得到回饋；離線寫通知時間；Token 過期另外講、可重發
import { expect } from '@playwright/test';
import { sql } from './board-helpers';
import { test } from './server';
import { noHScroll, ok, tokenLogin } from './settings-helpers';
import { aiToken, join, makeAi, publish } from './skill-helpers';

test('同步後：已通知幾隻、離線那列、Token 過期那列與重發', async ({ page, server }) => {
  const boss = await join(server, '林志明');
  // 先建、先改過期時間；後面再建 AI 時平台會重讀成員表
  const expired = await makeAi(server, boss.token, 'PG三號');
  sql(server, 'UPDATE participants SET token_expires_at = ? WHERE id = ?', Date.now() - 60_000, expired);
  const standby = await makeAi(server, boss.token, 'PG一號');
  const offline = await makeAi(server, boss.token, 'PG二號');
  await fetch(`${server.url}/api/notifications/count`, {
    headers: { Authorization: `Bearer ${aiToken(server, standby)}`, 'X-Aigile-Source': 'watcher' },
  });
  await publish(server, boss.token, '預設專案', 'pg-rules', { roles: ['PG'] });

  await page.setViewportSize({ width: 375, height: 800 });
  await tokenLogin(page, server, boss.token, '/my-ai');
  const bar = page.locator('#ma-sync');
  await expect(bar).toContainText('2 隻 AI 有技能要同步');
  await bar.locator('[data-sy-banner]').click(); // 打開清單就直接送出
  const top = page.locator('.sy-sum');
  await expect(top).toContainText('已通知 2 隻');
  await expect(top).toContainText('1 隻離線（上線後自動補）');
  await expect(top).toContainText('1 隻 Token 已過期');
  await expect(page.locator('.sy-top button')).toHaveText('已通知 2 隻');
  await expect(page.locator('.sy-top button')).toBeDisabled();
  await expect(page.locator(`[data-sy="${offline}"]`)).toContainText(
    /離線 · 已通知 \d{2}:\d{2}，上線後自動裝/,
  );
  const expiredRow = page.locator(`[data-sy="${expired}"]`);
  await expect(expiredRow).toContainText('Token 已過期，重發後才會同步');
  expect(await noHScroll(page)).toBe(true);

  await expiredRow.getByRole('button').click();
  await page.getByTestId('confirm-ok').click();
  await expect
    .poll(async () => {
      const { items } = await ok(server, boss.token, '/api/skill-sync');
      return items.find((a: { aiId: string }) => a.aiId === expired).tokenExpired;
    })
    .toBe(false);
});
