// 原 scripts/group-settings-ui-test.js：開放註冊與群組密碼立刻生效、留在群組異動紀錄；1280 與 375
import { expect } from '@playwright/test';
import { test } from './server';
import { noHScroll, ok, request, tokenLogin } from './settings-helpers';

test('群組加入設定：開關註冊、設定與清除群組密碼、異動紀錄', async ({ page, server }) => {
  const code = (await ok(server, null, '/api/join', 'POST', { name: '林志明', role: 'PO' })).token;
  const boss = (await ok(server, null, '/api/auth/code', 'POST', { code })).token;
  const health = async () => (await ok(server, null, '/api/health')) as Record<string, unknown>;
  const box = page.locator('.pm-join-set');
  const toggle = box.locator('[data-pp="openjoin"]');
  const input = page.locator('#pm-room-code');
  const clear = page.locator('[data-pp="roomclear"]');

  await page.setViewportSize({ width: 1280, height: 860 });
  await tokenLogin(page, server, boss, '/admin/group');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(box).toContainText('未設定');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  expect((await health()).openJoin).toBe(false);
  expect((await request(server, null, '/api/join', 'POST', { name: '陳大文', role: 'QA' })).status).toBe(403);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');

  // 太短不送出
  await input.fill('abc');
  await page.locator('[data-pp="roomcode"]').click();
  await page.waitForTimeout(300);
  expect((await health()).roomCodeRequired).toBe(false);
  await input.fill('tea-house-42');
  await page.locator('[data-pp="roomcode"]').click();
  await expect(clear).toBeVisible();
  await expect(box).toContainText('已設定');
  await expect(input).toHaveValue('');
  expect(await page.content()).not.toContain('tea-house-42');
  expect((await health()).roomCodeRequired).toBe(true);
  await ok(server, null, '/api/join', 'POST', { name: '陳大文', role: 'QA', roomCode: 'tea-house-42' });

  await box.locator('.pm-gs-log summary').click();
  for (const text of ['關閉開放註冊', '開放自己註冊', '設定群組密碼'])
    await expect(box.locator('.pm-gs-log')).toContainText(text);

  // 375：清除群組密碼
  await page.setViewportSize({ width: 375, height: 860 });
  await page.goto(`${server.url}/admin/group`);
  await expect(clear).toBeVisible();
  expect(await noHScroll(page)).toBe(true);
  const rect = (await input.boundingBox())!;
  expect(rect.x).toBeGreaterThanOrEqual(0);
  expect(rect.x + rect.width).toBeLessThanOrEqual(375);
  await clear.click();
  await page.locator('.confirm-root [data-ok]').click();
  await expect.poll(async () => (await health()).roomCodeRequired).toBe(false);
  await expect(clear).toHaveCount(0);
});
