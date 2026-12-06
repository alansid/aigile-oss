// UX 第二輪複看 R1、R2、R9：側欄人數的換行、「要你處理」頂列件數、頁首右側按鈕離搜尋鈕的距離（舊版 public/ 與新版 dist/ 共跑）
import { expect } from '@playwright/test';
import { test } from './server';
import { tokenLogin } from './settings-helpers';

test('側欄人數換行位置、要你處理頂列件數、頁首按鈕間距跟舊版一致', async ({ page, server }) => {
  test.setTimeout(120_000);
  const token = await server.createAdmin();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'en'));

  await tokenLogin(page, server, token, '/p/main/inbox');
  const presence = page.locator('.sb-presence-text');
  await expect(presence).toContainText('AIs: 0 working, 0 on standby');
  // 英文先斷在「working,」後面：人數那行與 AI 那行各自不拆開，AI 那行寬度不夠時才從逗號後換行
  const spans = await presence.locator('.nw').allInnerTexts();
  expect(spans.map(s => s.trim())).toEqual(['Humans: 1 online', 'AIs: 0 working,', '0 on standby']);
  await expect(page.locator('[data-tb-inbox-count]')).toHaveText('Nothing right now');

  // 頁首右側的按鈕群：每頁都離放大鏡鈕 10px（頁面按鈕與右側群組的間距），沒有空的區塊多出一格
  for (const path of ['/p/main/work', '/p/main/files', '/p/main/my-ai']) {
    await tokenLogin(page, server, token, path);
    await expect(page.locator('.tb-right')).toBeVisible();
    const gap = await page.evaluate(() => {
      const act = document.querySelector('#tb-act')!.getBoundingClientRect();
      const first = document.querySelector('.tb-right > :first-child')!.getBoundingClientRect();
      return Math.round(first.left - act.right);
    });
    expect(gap, path).toBe(10);
  }
});
