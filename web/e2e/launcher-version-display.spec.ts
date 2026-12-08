// 啟動彈窗版本與升級失敗原因顯示：回報版本時顯示實際版本與原因，舊版未回報時顯示版本過舊（不顯示「版本未知」）
import { expect } from '@playwright/test';
import { call } from './board-helpers';
import { ok, tokenLogin } from './settings-helpers';
import { react, test } from './server';

test('launch dialog displays reported launcher version and upgrade failure reason', async ({
  page,
  server,
}) => {
  test.skip(!react, 'React only');

  const owner = (await ok(server, null, '/api/join', 'POST', { name: '劉昱志', role: 'PO' })) as {
    token: string;
  };
  const ai = (await ok(server, owner.token, '/api/my-ais', 'POST', {
    name: '版本測試助手',
    roleKey: 'PG',
    role: '程式開發',
    projects: ['預設專案'],
    duties: '開發',
    style: '簡潔',
    autonomy: '依規則',
    mustConfirm: '無',
    handoff: '交給下一個',
  })) as { token: string };
  expect(ai.token).toBeTruthy();

  const { otp } = (await call(server, owner.token, '/api/launcher/otp', 'POST', {})) as { otp: string };
  const device = (await call(server, null, '/api/launcher/pair', 'POST', {
    otp,
    name: '舊版測試機',
    platform: 'win32',
    workspace: 'D:/isolated',
  })) as { token: string; launcherId: string };

  // 1) 舊版啟動器（<= 1.4.3）未帶 local-consent-v1 也未回報版本／upgrade-status
  await fetch(server.url + '/api/launcher/poll', {
    headers: { Authorization: 'Bearer ' + device.token },
  });

  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'zh'));
  await tokenLogin(page, server, owner.token, '/my-ai');
  const openDialog = async () => {
    const row = page.getByTestId('ai-row').filter({ hasText: '版本測試助手' });
    await row.getByTestId('ai-more').click();
    await page.getByTestId('ai-menu-local-change').click();
  };
  await openDialog();
  const updateBox = page.locator('[data-launcher-update]');
  await expect(updateBox).toBeVisible();
  await expect(updateBox).toContainText('啟動器版本過舊（未回報版本），需要 1.4.5 以上。');
  await expect(updateBox).not.toContainText('版本未知');

  // 2) 啟動器回報版本 1.4.4 且回報升級失敗原因 npm_failed
  await fetch(server.url + '/api/launcher/poll', {
    headers: { Authorization: 'Bearer ' + device.token, 'X-Aigile-Launcher-Version': '1.4.4' },
  });
  await call(server, device.token, '/api/launcher/upgrade-status', 'POST', {
    current: '1.4.4',
    required: '1.4.6',
    error: 'npm_failed',
  });

  await page.reload();
  await openDialog();
  await expect(updateBox).toContainText('啟動器目前為 1.4.4，需要 1.4.5 以上。');
  await expect(updateBox).toContainText('自動升級失敗：套件下載或執行失敗。');
});
