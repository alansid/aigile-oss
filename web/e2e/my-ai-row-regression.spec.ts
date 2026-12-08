import { expect } from '@playwright/test';
import { admin, passwordLogin, test } from './server';
import { sql } from './board-helpers';

test('我的 AI 列的頭像、說明與選單可見', async ({ page, server }) => {
  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'zh'));
  const token = await server.createAdmin();
  const common = {
    projects: ['預設專案'],
    duties: 'test',
    style: 'test',
    autonomy: 'test',
    mustConfirm: 'test',
    handoff: 'test',
  };
  await server.post('/api/my-ais', { ...common, name: '測試助手', roleKey: 'PG', role: '程式開發' }, token);
  const disabled = await server.post(
    '/api/my-ais',
    { ...common, name: '自訂助手', roleKey: 'custom', role: '自訂角色' },
    token,
  );
  await server.post(`/api/my-ais/${disabled.participantId}/disable`, {}, token);
  await server.post(
    '/api/my-ais',
    { ...common, name: '頭像助手', roleKey: 'PG', role: '程式開發', avatar: '🤖' },
    token,
  );
  const emptyRole = await server.post(
    '/api/my-ais',
    { ...common, name: '空角色助手', roleKey: 'PG', role: '程式開發' },
    token,
  );
  sql(server, 'UPDATE participants SET role = ? WHERE id = ?', '', emptyRole.participantId);
  for (let i = 0; i < 8; i++)
    await server.post(
      '/api/my-ais',
      { ...common, name: `測試列${i}`, roleKey: 'PG', role: '程式開發' },
      token,
    );
  await page.goto(server.url);
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  await page.goto(server.url + '/my-ai');
  const row = page.getByTestId('ai-row').filter({ hasText: '測試助手' });
  await expect(row).toBeVisible();
  await expect(row.locator('.avatar').first()).toContainText('PG');
  await expect(row.locator('.ma-meta')).not.toHaveText(/^\s*·/);
  await expect(row.locator('.ma-meta')).toContainText('程式開發');
  await expect(row.locator('.ma-meta')).toContainText('預設專案');
  const custom = page.getByTestId('ai-row').filter({ hasText: '自訂助手' });
  await expect(custom.locator('.avatar').first()).toContainText('自');
  await expect(
    page.getByTestId('ai-row').filter({ hasText: '頭像助手' }).locator('.avatar').first(),
  ).toContainText('🤖');
  const emptyMeta = page.getByTestId('ai-row').filter({ hasText: '空角色助手' }).locator('.ma-meta');
  await expect(emptyMeta).not.toContainText('程式開發');
  await expect(emptyMeta).not.toHaveText(/^\s*·/);
  const bottom = page.getByTestId('ai-row').filter({ hasText: '測試列7' });
  await bottom.evaluate(el => el.scrollIntoView({ block: 'end' }));
  const trigger = bottom.getByTestId('ai-more');
  const triggerBox = await trigger.boundingBox();
  expect(triggerBox!.y).toBeGreaterThan(page.viewportSize()!.height / 2);
  await trigger.click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await expect(menu.getByTestId('ai-menu-edit')).toBeVisible();
  await expect(menu.getByTestId('ai-menu-skills')).toBeVisible();
  await expect(menu.getByTestId('ai-menu-conn')).toBeVisible();
  await expect(menu.getByTestId('ai-menu-disable')).toBeVisible();
  await expect(menu.getByTestId('ai-menu-delete')).toBeVisible();
  await expect(menu.locator('button svg')).toHaveCount(await menu.locator('button').count());
  const icon = await menu.getByTestId('ai-menu-edit').locator('svg').boundingBox();
  expect(icon?.width).toBe(16);
  expect(icon?.height).toBe(16);
  const [editColor, deleteColor] = await Promise.all(
    ['edit', 'delete'].map(act =>
      menu.getByTestId(`ai-menu-${act}`).evaluate(el => getComputedStyle(el).color),
    ),
  );
  expect(deleteColor).not.toBe(editColor);
  const box = await menu.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(box!.y + box!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  expect(box!.y).toBeLessThan(triggerBox!.y);
  await page.keyboard.press('Escape');
  await row.scrollIntoViewIfNeeded();
  const topTrigger = row.getByTestId('ai-more');
  const topBox = await topTrigger.boundingBox();
  await topTrigger.click();
  await expect(menu).toBeVisible();
  const topMenu = await menu.boundingBox();
  expect(topMenu).not.toBeNull();
  expect(topMenu!.y).toBeGreaterThanOrEqual(topBox!.y + topBox!.height);
  expect(topMenu!.x).toBeGreaterThanOrEqual(0);
  expect(topMenu!.x + topMenu!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.keyboard.press('Escape');
  await custom.getByTestId('ai-more').click();
  await expect(menu.getByTestId('ai-menu-enable')).toBeVisible();
  await expect(menu.getByTestId('ai-menu-delete')).toBeVisible();
  await expect(menu.getByTestId('ai-menu-skills')).toHaveCount(0);
  await expect(menu.getByTestId('ai-menu-conn')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 375, height: 812 });
  await row.scrollIntoViewIfNeeded();
  await row.getByTestId('ai-more').click();
  const narrowMenu = await menu.boundingBox();
  expect(narrowMenu).not.toBeNull();
  expect(narrowMenu!.x).toBeGreaterThanOrEqual(0);
  expect(narrowMenu!.x + narrowMenu!.width).toBeLessThanOrEqual(375);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await menu.getByTestId('ai-menu-conn').click();
  await expect(row.getByRole('tab', { name: /接入|Connect/ })).toHaveAttribute('aria-selected', 'true');
});
