// 原 scripts/layout-clip-test.js：有東西比畫面寬、或程式捲動時，整頁不能被往左推（側欄左邊被切掉）
import { expect, type Page } from '@playwright/test';
import { test } from './server';
import { ok, tokenLogin } from './settings-helpers';

// 在頂欄塞一個很寬的東西，再用各種方式往右捲，回報側欄位置和各層捲了多少
const shove = (page: Page, bar: string) =>
  page.evaluate(async selector => {
    const wide = document.createElement('div');
    wide.style.cssText = 'flex:none;width:2600px;height:4px';
    document.querySelector(selector)!.append(wide);
    wide.scrollIntoView({ inline: 'end', block: 'nearest' });
    document.documentElement.scrollLeft = 80;
    document.body.scrollLeft = 80;
    window.scrollTo(80, 0);
    const app = document.querySelector('.app');
    const side = document.querySelector('.sidebar');
    if (app) app.scrollLeft = 80;
    if (side) side.scrollLeft = 80;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const out = {
      left: Math.round(document.querySelector(selector)!.getBoundingClientRect().left),
      side: side ? Math.round(side.getBoundingClientRect().left) : 0,
      scrolled: window.scrollX + (app?.scrollLeft ?? 0) + (side?.scrollLeft ?? 0),
    };
    wide.remove();
    return out;
  }, bar);

test('整頁不會被橫向捲走：總覽、我的 AI、專案內、手機', async ({ page, server }) => {
  const boss = await ok(server, null, '/api/join', 'POST', { name: '林志明', role: 'PO' });
  const project = (await ok(server, boss.token, '/api/projects')).items[0];
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const path of ['/', '/my-ai', `/p/${encodeURIComponent(project.slug || project.id)}/messages`]) {
    await tokenLogin(page, server, boss.token, path);
    await expect(page.locator('.sidebar')).toBeVisible();
    await expect(page.locator('.topbar')).toBeVisible();
    const r = await shove(page, '.topbar');
    expect({ side: r.side, scrolled: r.scrolled }, path).toEqual({ side: 0, scrolled: 0 });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.mobile-top')).toBeVisible();
  const m = await shove(page, '.mobile-top');
  expect({ left: m.left, scrolled: m.scrolled }).toEqual({ left: 0, scrolled: 0 });
});
