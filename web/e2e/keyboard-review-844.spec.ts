import path from 'node:path';
import { expect, type Page } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { noHScroll, ok, tokenLogin } from './settings-helpers';
import { test } from './server';

test.use({ viewport: { width: 1280, height: 900 } });

async function capture(page: Page, name: string) {
  if (process.env.PLAT844_SHOTS)
    await page.screenshot({
      path: path.join(process.env.PLAT844_SHOTS, name + '.png'),
      animations: 'disabled',
    });
}

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test(`a link from the overview focuses the matching inbox row (${reducedMotion})`, async ({
    page,
    server,
  }) => {
    const s = await setup(server);
    await call(server, s.ai, '/api/messages', 'POST', {
      project: '預設專案',
      requestId: requestId(),
      text: '請看這筆待辦',
      recipientIds: [s.meId],
      replyFrom: [s.meId],
    });
    await page.emulateMedia({ reducedMotion });
    await openApp(page, server);
    await page.locator('[data-hub-choice="tab"][data-value="needs"]').click();
    const link = page.locator('.hub-needs [data-hub-todo^="n:"]').filter({ hasText: '請看這筆待辦' });
    const key = await link.getAttribute('data-hub-todo');
    await link.press('Enter');
    const row = page.locator(`[data-attention-focus="${key}"]`);
    await expect(row).toBeFocused();
    if (reducedMotion === 'reduce') {
      await expect(row).not.toHaveClass(/\bflash\b/);
      await capture(page, 'inbox');
    } else {
      await expect(row).toHaveCSS('animation-name', 'flash');
    }
    await page.keyboard.press('Tab');
    expect(await row.evaluate(el => el.contains(document.activeElement))).toBe(true);
  });
}

test('opening other sign-in methods keeps focus on the selected form tab', async ({ page, server }) => {
  await server.createAdmin();
  await page.goto(server.url);
  await page.locator('#login-more').press('Enter');
  const password = page.getByTestId('login-tab-pwd');
  await expect(password).toBeVisible();
  await capture(page, 'login');
  await expect(password).toBeFocused();
  await expect(password).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowRight');
  const pair = page.getByTestId('login-tab-pair');
  await expect(pair).toBeFocused();
  await expect(page.getByRole('tabpanel', { name: '配對裝置' })).toBeVisible();
});

test('AI tabs support roving keyboard focus and label the current panel', async ({ page, server }) => {
  await setup(server);
  await openApp(page, server, '/my-ai');
  const row = page.getByTestId('ai-row').filter({ hasText: '程式助手' });
  await row.locator('.ma-meta').click();
  const panel = row.getByTestId('ai-panel');
  await panel.getByTestId('ai-tab-conn').press('ArrowRight');
  const skills = panel.getByTestId('ai-tab-skills');
  await capture(page, 'ai');
  await expect(skills).toBeFocused();
  await expect(skills).toHaveAttribute('aria-selected', 'true');
  await expect(panel.getByTestId('ai-tab-conn')).toHaveAttribute('tabindex', '-1');
  await expect(panel.getByRole('tabpanel', { name: '技能' })).toHaveAttribute(
    'id',
    (await skills.getAttribute('aria-controls'))!,
  );
  await page.keyboard.press('End');
  await expect(panel.getByTestId('ai-tab-set')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(panel.getByRole('tabpanel', { name: '設定' })).toBeFocused();
});

test('repository movement keeps keyboard focus on the moved row and announces position', async ({
  page,
  server,
}) => {
  const token = await server.createAdmin();
  await ok(server, token, `/api/projects/${encodeURIComponent('預設專案')}/repo`, 'PUT', {
    items: [
      { name: 'Frontend', url: 'https://github.com/example/web', branch: 'main', primary: true },
      { name: 'Backend', url: 'https://github.com/example/api', branch: 'stable', primary: false },
    ],
  });
  await tokenLogin(page, server, token, '/p/main/settings/repositories');
  const rows = page.locator('#repo-form .repo-row');
  await expect(rows).toHaveCount(2);
  await capture(page, 'repository');
  await rows.nth(1).getByRole('button', { name: '上移', exact: true }).press('Space');
  await expect(rows.first().getByRole('textbox', { name: '名稱' })).toHaveValue('Backend');
  const up = rows.first().getByRole('button', { name: '上移', exact: true });
  await expect(up).toBeFocused();
  await expect(up).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('#repo-form [role="status"]')).toHaveText('Backend 已移到第 1 個，共 2 個');
  await rows.first().getByRole('button', { name: '下移', exact: true }).press('Enter');
  await expect(rows.nth(1).getByRole('textbox', { name: '名稱' })).toHaveValue('Backend');
  await expect(rows.nth(1).getByRole('button', { name: '下移', exact: true })).toBeFocused();
  expect(await noHScroll(page)).toBe(true);
});

test('model URL and API key have associated labels and descriptions', async ({ page, server }) => {
  const token = await server.createAdmin();
  await page.route('**/check-url', route =>
    route.fulfill({ json: { ok: false, error: '測試用網址格式錯誤' } }),
  );
  await tokenLogin(page, server, token, '/p/main/settings/models');
  await page.locator('[data-mc="new"]').click();
  const url = page.getByLabel('網址', { exact: true });
  await url.focus();
  await expect(page.locator('.mc-bad')).toHaveText(/測試用網址格式錯誤/);
  await capture(page, 'model');
  await expect(url).toHaveAccessibleDescription(/測試用網址格式錯誤/);
  await expect(url).toHaveAttribute('aria-invalid', 'true');
  await page.keyboard.press('Tab');
  const key = page.getByLabel('API 金鑰', { exact: true });
  await expect(key).toBeFocused();
  await expect(key).toHaveAccessibleDescription(/.*只有專案負責人和管理員能貼/);
});
