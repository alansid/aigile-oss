// 原 scripts/token-expired-ui-test.js：Token 過期的 AI 不能顯示在線；摘要分開寫；頂部提醒一行、可收起
import { expect } from '@playwright/test';
import { sql } from './board-helpers';
import { test } from './server';
import { noHScroll, ok, tokenLogin } from './settings-helpers';
import { aiToken, join, makeAi } from './skill-helpers';

test('Token 過期與快到期：列上狀態、摘要、頂部提醒收起後不再跳', async ({ page, server }) => {
  const boss = await join(server, '林志明');
  const expired = await makeAi(server, boss.token, '過期一號');
  const soon = await makeAi(server, boss.token, '快到期二號');
  const fine = await makeAi(server, boss.token, '正常三號');
  await ok(server, aiToken(server, fine), '/api/me');
  // 過期一號剛剛還有活動，照樣不能算在線
  const now = Date.now();
  sql(
    server,
    'UPDATE participants SET token_expires_at = ?, last_seen_at = ?, standby_at = ? WHERE id = ?',
    now - 60_000,
    now,
    now,
    expired,
  );
  sql(server, 'UPDATE participants SET token_expires_at = ? WHERE id = ?', now + 5 * 3600_000, soon);

  await page.setViewportSize({ width: 375, height: 800 });
  await tokenLogin(page, server, boss.token, '/my-ai');
  const row = (id: string) => page.locator(`[data-ma="${id}"]`);
  await expect(row(expired).locator('.ma-st')).toHaveText('Token 已過期，連不上');
  await expect(row(expired).locator('.ma-st')).toHaveClass(/\bbad\b/);
  await expect(row(expired).locator('[data-act="reissue"]').first()).toBeVisible();
  await expect(row(fine).locator('.ma-st')).toContainText('在線');
  await expect(row(soon).locator('.ma-tag[data-act="reissue"]')).toContainText('到期');
  const summary = page.locator('#ma-sum');
  await expect(summary).toContainText('3 隻 · 1 在線');
  await expect(summary).toContainText('Token 已過期 1 隻');
  await expect(summary).toContainText('Token 快到期 1 隻');

  const alert = page.locator('#token-alert');
  await expect(alert).toContainText('過期一號');
  expect((await alert.boundingBox())!.height).toBeLessThanOrEqual(48);
  expect(await noHScroll(page)).toBe(true);
  await alert.locator('.alert-close').click();
  await expect(alert).toBeHidden();
  await page.reload();
  await expect(row(expired)).toBeVisible();
  await expect(alert).toBeHidden();

  // 另一隻也過期了才再出現
  sql(server, 'UPDATE participants SET token_expires_at = ? WHERE id = ?', Date.now() - 1000, soon);
  await makeAi(server, boss.token, '觸發重讀'); // 新增 AI 會讓平台重讀成員表
  await page.reload();
  await expect(alert).toContainText('快到期二號');
});
