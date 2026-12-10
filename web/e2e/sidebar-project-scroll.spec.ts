// 原 scripts/sidebar-project-scroll-test.js：專案很多時，側欄展開和收合都捲得到最後一個
import { expect } from '@playwright/test';
import { test } from './server';
import { ok, tokenLogin } from './settings-helpers';

test('30 個專案：側欄展開、收合都點得到最後一個', async ({ page, server }) => {
  const user = await ok(server, null, '/api/join', 'POST', { name: 'Alex', role: 'PG' });
  let lastId = '';
  for (let i = 1; i <= 30; i++) {
    const name = i === 30 ? 'qqq' : `Project ${String(i).padStart(2, '0')}`;
    lastId = (await ok(server, user.token, '/api/projects', 'POST', { name })).id;
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  for (const collapsed of [false, true]) {
    await tokenLogin(page, server, user.token);
    const last = page.locator(`.sidebar [data-proj="${lastId}"]`);
    await expect(last).toBeAttached();
    if (collapsed && !(await page.locator('.sidebar.narrow').count()))
      await page.locator('#side-toggle').click();
    const todo = page.locator('.sidebar [data-hub-todo-open]');
    const before = (await todo.boundingBox())!.y; // 收合有寬度動畫，只比上下位置
    await page.locator('.sidebar .hs-projects').hover();
    await expect(async () => {
      await page.mouse.wheel(0, 800);
      await expect(last).toBeInViewport({ ratio: 1, timeout: 200 });
    }).toPass();
    // 只有專案清單在捲，上面的固定項目不動
    expect((await todo.boundingBox())!.y).toBe(before);
    await last.click();
    await expect(page).toHaveURL(/\/p\//);
  }
});
