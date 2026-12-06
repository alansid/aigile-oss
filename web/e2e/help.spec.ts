// 說明導覽與版本紀錄畫面測試（舊版 public/ 與新版 dist/ 共跑）
import fs from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { admin, passwordLogin, react, test, type Server } from './server';

async function loginAndGo(page: Page, server: Server, path: string, lang = 'zh') {
  await server.createAdmin();
  await page.addInitScript(l => localStorage.setItem('aigile-lang', l), lang);
  await page.goto(server.url);
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  await page.goto(`${server.url}${path}`);
}

test('說明目錄與章節載入', async ({ page, server }) => {
  await loginAndGo(page, server, '/help');
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('body')).toContainText(/說明|Help/);
  await expect(page.locator('.help-toc')).toBeVisible();

  await page.locator('.help-toc a').first().click();
  await expect(page.locator('.help-ch')).toBeVisible();
});

test('英文說明目錄使用舊版文字與目前頁面狀態', async ({ page, server }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await loginAndGo(page, server, '/help', 'en');
  await expect(page.locator('.help-index')).toContainText(
    'New here? Start with chapters 1 and 2. Stuck? See chapter 5.',
  );
  await expect(page.locator('#help-ask-q')).toHaveText('Will you bring your own AI?');
  const labels = page.locator('.help-toc .ht-n');
  await expect(labels).toHaveCount(7);
  for (let index = 0; index < 7; index++) {
    await expect(labels.nth(index)).toHaveText(new RegExp(`^Chapter ${index + 1} ·`));
  }

  const help = page.locator('.topbar .help-btn');
  await expect(help).toHaveAttribute('aria-current', 'page');
  const activeBackground = await help.evaluate(element => getComputedStyle(element).backgroundColor);
  await page.locator('.help-toc a').first().click();
  await expect(help).toHaveAttribute('aria-current', 'page');
  await page.goto(`${server.url}/p/main/messages`);
  await expect(help).toBeVisible();
  await expect(help).not.toHaveAttribute('aria-current', 'page');
  expect(await help.evaluate(element => getComputedStyle(element).backgroundColor)).not.toBe(
    activeBackground,
  );
});

test('版本紀錄與流程圖分頁載入', async ({ page, server }) => {
  await loginAndGo(page, server, '/releases');
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('body')).toContainText(/版本紀錄|Releases/);

  await page.getByRole('tab', { name: /流程圖|Flows/ }).click();
  await expect(page.locator('.md-doc')).toBeVisible();
});

test.describe('說明導覽並排截圖', () => {
  const out = process.env.SHOTS;
  test.skip(!out, '只在要出比對截圖時跑');
  test.use({ viewport: { width: 1280, height: 800 } });
  for (const lang of ['zh', 'en']) {
    test(`說明頁 ${lang}`, async ({ page, server }) => {
      await loginAndGo(page, server, '/help', lang);
      await page.waitForTimeout(800);
      fs.mkdirSync(out!, { recursive: true });
      await page.screenshot({ path: `${out}/help-${lang}-${react ? 'react' : 'old'}.png` });
    });
    test(`版本紀錄 ${lang}`, async ({ page, server }) => {
      await loginAndGo(page, server, '/releases', lang);
      await page.waitForTimeout(800);
      fs.mkdirSync(out!, { recursive: true });
      await page.screenshot({ path: `${out}/releases-${lang}-${react ? 'react' : 'old'}.png` });
    });
  }
});

test('說明章節頁：右側本章段落目錄、頂列標題帶章號', async ({ page, server }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await loginAndGo(page, server, '/help/3', 'en');
  await expect(page.locator('.help-ch')).toBeVisible();
  await expect(page.locator('.topbar')).toContainText('Help · Chapter 3');
  const rail = page.locator('nav.help-rail');
  await expect(rail).toBeVisible();
  await expect(rail).toContainText('On this page');
  const items = rail.locator('button');
  expect(await items.count()).toBeGreaterThan(3);
  await items.nth(2).click();
  await expect(items.nth(2)).toHaveAttribute('aria-current', 'location');
  await rail.getByRole('button', { name: /Back to top/ }).click();
  await expect(items.first()).toHaveAttribute('aria-current', 'location');
});

test('側欄頭部：建好還沒接入的 AI 寫出數量', async ({ page, server }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const token = await server.createAdmin();
  const post = (p: string, body: unknown) =>
    fetch(server.url + p, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
  const project = (
    (await (
      await fetch(server.url + '/api/projects', { headers: { Authorization: `Bearer ${token}` } })
    ).json()) as {
      items: { id: string }[];
    }
  ).items[0].id;
  const r = await post('/api/my-ais', {
    projects: [project],
    roleKey: 'PG',
    role: 'PG',
    name: 'FreshAI',
    duties: 'x',
    style: 'x',
    autonomy: 'x',
    mustConfirm: 'x',
    handoff: 'x',
  });
  expect(r.ok).toBeTruthy();
  await page.addInitScript(l => localStorage.setItem('aigile-lang', l), 'en');
  await page.goto(server.url);
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  await expect(page.locator('.sb-presence-text')).toContainText('1 not connected yet');
});
