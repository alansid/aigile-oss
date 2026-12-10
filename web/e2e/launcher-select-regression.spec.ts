import { expect } from '@playwright/test';
import { call } from './board-helpers';
import { admin, passwordLogin, test } from './server';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'zh'));
});

for (const width of [1280, 375]) {
  test(`啟動視窗的下拉可操作且不超出畫面（${width}）`, async ({ page, server }) => {
    await page.setViewportSize({ width, height: 850 });
    const token = await server.createAdmin();
    const ai = await server.post(
      '/api/my-ais',
      {
        projects: ['預設專案'],
        roleKey: 'PG',
        role: 'PG',
        name: '測試助手',
        duties: 'test',
        style: 'test',
        autonomy: 'test',
        mustConfirm: 'test',
        handoff: 'test',
      },
      token,
    );
    await page.route('**/api/launcher', route =>
      route.fulfill({
        json: {
          ais: { [ai.participantId]: { registered: false } },
          launchers: [
            {
              id: 'pc1',
              name: 'Test PC',
              platform: 'win32',
              online: true,
              capabilities: ['local-consent-v1'],
              folders: ['D:/work'],
              ais: [],
            },
          ],
          logs: [],
        },
      }),
    );
    await page.goto(server.url);
    await passwordLogin(page, admin.username, admin.password);
    await expect(page.getByTestId('app')).toBeVisible();
    await page.goto(server.url + '/my-ai');
    const row = page.getByTestId('ai-row').filter({ hasText: '測試助手' });
    await row.getByTestId('ai-more').click();
    await page.getByTestId('ai-menu-local-change').click();
    const dialog = page.locator('.ma-launch-dialog');
    await expect(dialog).toBeVisible();
    const device = page.getByTestId('launch-device');
    await device.click();
    const menu = page.locator('.ui-sel-menu:visible');
    const box = await menu.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    expect(box!.y + box!.height).toBeLessThanOrEqual(850);
    await page.getByRole('option', { name: /新電腦/ }).click();
    await expect(dialog.locator('[data-pair] code')).toContainText('--otp');
    const tool = page.getByTestId('launch-tool');
    await tool.click();
    const toolBox = await page.locator('.ui-sel-menu:visible').boundingBox();
    expect(toolBox).not.toBeNull();
    expect(toolBox!.y).toBeGreaterThanOrEqual(0);
    expect(toolBox!.y + toolBox!.height).toBeLessThanOrEqual(850);
    await page.getByRole('option', { name: 'Codex' }).click();
    await expect(tool).toContainText('Codex');
    // 上一個選單關閉後會把焦點還給按鈕（晚一拍）；等它還完再開，否則剛開的選單焦點被搶走
    await expect(page.locator('.ui-sel-menu')).toHaveCount(0);
    await expect(tool).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('.ui-sel-menu:visible')).toBeVisible();
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('.ui-sel-opt:focus')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(tool).not.toContainText('Codex');
    await tool.click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.ui-sel-menu:visible')).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await expect(tool).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    if (width === 1280) {
      await page
        .getByRole('button', { name: /新增 AI/ })
        .first()
        .click();
      await page.getByRole('button', { name: '角色範本' }).click();
      await expect(page.getByRole('option').first()).toBeVisible();
      await page.keyboard.press('Escape');
    }
  });
}

test('新電腦配對後啟動，等本機確認及 AI 接入再完成', async ({ page, server }) => {
  const token = await server.createAdmin();
  const ai = await server.post(
    '/api/my-ais',
    {
      projects: ['預設專案'],
      roleKey: 'PG',
      role: 'PG',
      name: '配對助手',
      duties: 'test',
      style: 'test',
      autonomy: 'test',
      mustConfirm: 'test',
      handoff: 'test',
    },
    token,
  );
  await page.goto(server.url);
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  await page.goto(server.url + '/my-ai');
  await page.getByTestId('ai-row').getByTestId('ai-more').click();
  await page.getByTestId('ai-menu-local-change').click();
  const dialog = page.locator('.ma-launch-dialog');
  const command = dialog.locator('[data-pair] code');
  await expect(command).toContainText('--otp-stdin');
  const otp = (await command.textContent())!.trim().match(/^echo\s+([A-HJKMNP-Z2-9]{8})\s+\|/)?.[1];
  expect(otp).toBeTruthy();
  const folder = 'D:/fixture/pairing';
  const device = await server.post('/api/launcher/pair', {
    otp,
    name: '測試電腦',
    platform: 'win32',
    workspace: folder,
  });
  const poll = async () => {
    const response = await fetch(`${server.url}/api/launcher/poll`, {
      headers: { Authorization: `Bearer ${device.token}`, 'X-Aigile-Local-Consent': '1' },
    });
    expect(response.ok).toBe(true);
    return response.json();
  };
  await poll();
  await expect(dialog).toContainText('測試電腦', { timeout: 15000 });
  await page.getByTestId('launch-tool').click();
  await page.getByRole('option', { name: 'Codex' }).click();
  await page.getByTestId('launch-go').click();
  await expect(page.getByTestId('launch-progress')).toContainText('等待電腦');
  let job: { id: string; aiId: string; requiresLocalConsent: boolean } | undefined;
  await expect
    .poll(async () => {
      job = (await poll()).jobs.find((item: { aiId: string }) => item.aiId === ai.participantId);
      return !!job;
    })
    .toBe(true);
  expect(job!.requiresLocalConsent).toBe(true);
  const state = await call(server, token, '/api/launcher');
  const generation = state.launchers[0].folderUsage.find(
    (item: { folder: string }) => item.folder === folder,
  ).generation;
  await call(server, device.token, `/api/launcher/jobs/${job!.id}/approval/claim`, 'POST', {});
  await call(server, device.token, `/api/launcher/jobs/${job!.id}/approval/accept`, 'POST', { generation });
  const setup = await fetch(`${server.url}/api/launcher/jobs/${job!.id}/setup`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${device.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ folder, currentToken: ai.token }),
  });
  expect(setup.status).toBe(200);
  await call(server, device.token, `/api/launcher/jobs/${job!.id}/ack`, 'POST', { status: 'opened' });
  await new Promise(resolve => setTimeout(resolve, 20));
  await call(server, ai.token, '/api/me');
  await expect(page.getByTestId('launch-progress')).toContainText('已啟動並接入', { timeout: 15000 });
  await dialog.getByRole('button', { name: '完成', exact: true }).click();
  await expect(dialog).toHaveCount(0);
});
