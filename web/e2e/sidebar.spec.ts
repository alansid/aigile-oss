import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { test } from './server';

for (const lang of ['zh', 'en']) {
  test(`collapsed sidebar keeps navigation reachable in ${lang}`, async ({ page, server }) => {
    test.setTimeout(90_000);
    const { ai, meId } = await setup(server);
    for (let index = 0; index < 3; index++) {
      await call(server, ai, '/api/messages', 'POST', {
        project: '預設專案',
        requestId: requestId(),
        text: 'Review sample ' + index,
        recipientIds: [meId],
        replyFrom: [meId],
      });
    }
    await page.setViewportSize({ width: 1280, height: 810 });
    await openApp(page, server, '/hub', lang);
    const sidebar = page.locator('.sidebar:visible');
    const toggle = sidebar.locator('#side-toggle');
    const collapsed = () => expect(sidebar).toHaveCSS('width', '64px');
    const expanded = () => expect(sidebar).toHaveCSS('width', '264px');
    const tooltip = page.locator('.side-hint:visible');
    for (const width of [1280, 1600]) {
      await page.setViewportSize({ width, height: 810 });
      await expanded();
      const main = page.locator('.main:visible');
      const before = (await main.boundingBox())!.width;
      await toggle.click();
      await collapsed();
      expect((await main.boundingBox())!.width).toBeGreaterThan(before);
      await expect(toggle).toHaveAttribute('title', lang === 'en' ? 'Expand menu' : '展開選單');
      const pending = sidebar.locator('[data-hub-todo-open]');
      await expect(pending.locator('.hs-n')).toHaveText('3');
      await pending.hover();
      await expect(tooltip).toHaveText(lang === 'en' ? 'Needs you · 3' : '要你處理 · 3');
      for (const [selector, icon, label] of [
        ['[data-hub-newproj]', '＋', lang === 'en' ? 'Add project' : '新增專案'],
        ['[data-join-open]', '↪', lang === 'en' ? 'Request to join a project' : '申請加入專案'],
      ]) {
        const button = sidebar.locator(selector);
        await expect(button.locator('.hs-ico')).toHaveText(icon!);
        await button.hover();
        await expect(tooltip).toHaveText(label!);
      }
      await page.reload();
      await collapsed();
      await page.evaluate(() => {
        const input = document.createElement('input');
        input.id = 'sidebar-keyboard-fixture';
        document.body.append(input);
        input.focus();
      });
      await page.keyboard.press('[');
      await collapsed();
      await page.locator('#sidebar-keyboard-fixture').evaluate(input => input.remove());
      await page.keyboard.press('[');
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expanded();
    }
    await page.goto(server.url + '/p/main/messages');
    await toggle.click();
    await collapsed();
    await sidebar.locator('.ph-swap .pico').click();
    const option = page.locator('.ps-list [data-proj]:visible, .ps-list [role=menuitem]:visible').first();
    await expect(option).toBeVisible();
    await option.click();
    await page.setViewportSize({ width: 375, height: 810 });
    await expect(sidebar).toBeHidden();
    await page.locator('#menu-btn:visible').click();
    await expect(page.locator('#sheet:visible, .react-mobile-sheet:visible')).toBeVisible();
  });
}
