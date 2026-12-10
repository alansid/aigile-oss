// 上線後問題 #1、#2：頭像選單「工作區」在「平台」那組最上面（🏢）；專案設定改放左側選單最下面（只有 React）
import { expect } from '@playwright/test';
import { test } from './server';
import { tokenLogin } from './settings-helpers';

test.use({ viewport: { width: 1280, height: 800 } });

for (const en of [false, true]) {
  test(`頭像選單工作區位置與左側選單設定（${en ? '英文' : '中文'}）`, async ({ page, server }) => {
    test.skip(process.env.WEB !== 'react', '舊版維持原樣，只有 React 改');
    test.setTimeout(120_000);
    const token = await server.createAdmin();
    if (en) await page.addInitScript(() => localStorage.setItem('aigile-lang', 'en'));
    await tokenLogin(page, server, token, '/p/main/messages');

    // #2 設定在文件之後、隔細線；專案卡上沒有齒輪
    await expect(page.locator('.ph-gear')).toHaveCount(0);
    const nav = page.locator('#desktop-navigation');
    await expect(nav.locator('[data-nav-pset]')).toBeVisible(); // 選單畫完才讀文字
    const labels = await nav.locator('button').allInnerTexts();
    expect(labels.at(-1)?.trim()).toBe(en ? 'Settings' : '設定');
    expect(labels.at(-2)).toMatch(en ? /Files|Docs/ : /文件/);
    await expect(nav.locator('hr.nav-sep')).toHaveCount(1);
    const settings = nav.locator('[data-nav-pset]');
    await expect(settings.locator('.nav-ro')).toHaveCount(0); // 管理員不是「只能看」
    await settings.click();
    expect(new URL(page.url()).pathname).toBe('/p/main/settings/basics');
    await expect(settings).toHaveAttribute('aria-current', 'page');

    // #1 工作區移到「平台」那組最上面（版本紀錄上方），有 🏢 圖示
    await page.getByTestId('avatar-button').first().click();
    const items = (await page.locator('#av-menu [role="menuitem"]').allInnerTexts()).map(s => s.trim());
    const ws = items.findIndex(s => /工作區|Workspaces/.test(s));
    const rel = items.findIndex(s => /版本紀錄|Release notes|Releases|Version/.test(s));
    const myAi = items.findIndex(s => /我的 AI|My AIs/.test(s));
    expect(ws).toBeGreaterThan(myAi);
    expect(ws).toBe(rel - 1);
    expect(items[ws]).toContain('🏢');
    await page.locator('[data-av="workspaces"]').click();
    await expect(page.locator('.modal')).toBeVisible();
  });
}
