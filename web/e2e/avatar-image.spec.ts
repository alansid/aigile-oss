// 上傳過的頭像圖要顯示在成員頭像上（舊版 public/ 與新版 dist/ 共跑）
import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { test } from './server';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAIAAABMXPacAAAA1klEQVR4nO3RAQkAMAzAsPlXOxk3sVAo9CJmeXPvDqAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAADaAfXLyg4sH0mI4AAAAASUVORK5CYII=',
  'base64',
);

test('自己上傳的頭像顯示在右上角與訊息', async ({ page, server }) => {
  const s = await setup(server);
  const res = await fetch(`${server.url}/api/me/avatar`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${s.token}`, 'Content-Type': 'image/png' },
    body: PNG,
  });
  expect(res.ok, await res.text()).toBe(true);
  await call(server, s.token, '/api/messages', 'POST', {
    requestId: requestId(),
    project: '預設專案',
    text: '有頭像的訊息',
  });
  await openApp(page, server, '/p/main/messages');

  await expect(page.locator('.av-btn:visible .avatar.img-on')).toBeVisible();
  await expect(page.locator('#messages .msg .avatar.img-on').first()).toBeVisible();
});
