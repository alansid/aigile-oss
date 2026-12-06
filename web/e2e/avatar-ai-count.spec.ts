// 頭像選單的「我的 AI」旁邊要有數量（只讀 /api/my-ais?count=1，不載整份名單）
import { expect } from '@playwright/test';
import { test } from './server';
import { call, openApp, setup } from './board-helpers';

test('頭像選單顯示我的 AI 數量', async ({ page, server }) => {
  const s = await setup(server);
  await call(server, s.token, '/api/my-ais', 'POST', {
    projects: ['預設專案'],
    roleKey: 'PG',
    role: 'PG',
    name: '第二隻',
    duties: 'x',
    style: 'x',
    autonomy: 'x',
    mustConfirm: 'x',
    handoff: 'x',
  });
  await openApp(page, server, '/');
  await page.getByTestId('avatar-button').first().click();
  await expect(page.locator('[data-av="myai"]')).toContainText('2');
});
