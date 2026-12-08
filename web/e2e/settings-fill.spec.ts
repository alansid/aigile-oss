// 原 scripts/settings-fill-ui-test.js：專案設定頁撐滿主畫面（標題列左右貼齊、左側分類底色到底、不超出），375 整頁
import { expect, type Page } from '@playwright/test';
import { test } from './server';
import { ok, tokenLogin } from './settings-helpers';

const SECTIONS = [
  'basics',
  'repositories',
  'membership',
  'roles',
  'workflow',
  'templates',
  'models',
  'knowledge',
];

const geometry = (page: Page) =>
  page.evaluate(() => {
    const rect = (s: string) => document.querySelector(s)!.getBoundingClientRect();
    const main = document.querySelector<HTMLElement>('#page-work')!;
    const style = getComputedStyle(main);
    const box = main.getBoundingClientRect();
    const content = rect('.settings-content');
    const head = rect('.project-settings-header');
    const nav = rect('.settings-nav');
    const out = [...document.querySelectorAll<HTMLElement>('.settings-content *')]
      .filter(
        e =>
          e.offsetParent &&
          !e.closest('[class*="scroll"], .tbl-wrap') &&
          e.getBoundingClientRect().right > content.right + 1,
      )
      .slice(0, 3)
      .map(e => `${e.tagName}.${e.className}`);
    return {
      head: { left: head.left, right: head.right },
      nav: { left: nav.left, right: nav.right, bottom: nav.bottom },
      content: { left: content.left, right: content.right },
      inner: {
        left: box.left + parseFloat(style.paddingLeft),
        right: box.left + main.clientWidth - parseFloat(style.paddingRight),
        bottom: box.bottom - parseFloat(style.paddingBottom),
      },
      out,
      wide: document.documentElement.scrollWidth > innerWidth || main.scrollWidth > main.clientWidth + 1,
    };
  });

const ready = (page: Page) => expect(page.locator('.settings-panel')).toContainText(/\S/);
const near = (a: number, b: number, label: string) =>
  expect(Math.abs(a - b), `${label}: ${a} / ${b}`).toBeLessThanOrEqual(1);

test('專案設定頁撐滿主畫面：三種寬度、管理員與成員、儲存列、英文、手機', async ({ page, server }) => {
  test.setTimeout(150_000);
  const join = async (name: string, role: string) => {
    const joined = await ok(server, null, '/api/join', 'POST', { name, role });
    const device = await ok(server, null, '/api/auth/code', 'POST', { code: joined.token });
    return { token: device.token as string, id: joined.participant.participantId as string };
  };
  const owner = await join('SetAdmin', 'PO');
  const viewer = await join('SetViewer', 'UX');
  const project = (await ok(server, owner.token, '/api/projects')).items.find(
    (p: { archived?: boolean }) => !p.archived,
  );
  await ok(server, owner.token, `/api/participants/${viewer.id}/projects`, 'PUT', { projects: [project.id] });
  const root = `${server.url}/p/${encodeURIComponent(project.slug)}`;

  for (const [who, token] of [
    ['owner', owner.token],
    ['viewer', viewer.token],
  ] as const) {
    await tokenLogin(page, server, token);
    for (const [width, height] of [
      [1280, 800],
      [1650, 900],
      [1920, 1080],
    ] as const) {
      await page.setViewportSize({ width, height });
      for (const section of SECTIONS) {
        await page.goto(`${root}/settings/${section}`);
        await ready(page);
        const label = `${who} ${width} ${section}`;
        await expect
          .poll(async () => (await geometry(page)).out, { message: `${label} 內容沒超出` })
          .toEqual([]);
        const g = await geometry(page);
        near(g.head.left, g.inner.left, `${label} 標題列左邊`);
        near(g.head.right, g.inner.right, `${label} 標題列右邊`);
        near(g.nav.left, g.inner.left, `${label} 左側分類左邊`);
        near(g.content.right, g.inner.right, `${label} 內容右邊`);
        expect(g.nav.bottom, `${label} 左側分類底色到底`).toBeGreaterThanOrEqual(g.inner.bottom - 1);
        expect(g.nav.right, `${label} 不重疊`).toBeLessThanOrEqual(g.content.left);
        expect(g.wide, `${label} 橫向捲動`).toBe(false);
      }
    }
  }

  // 邊距跟文件頁一樣
  await page.setViewportSize({ width: 1650, height: 900 });
  await tokenLogin(page, server, owner.token);
  await page.goto(`${root}/files`);
  await expect(page.locator('#page-work > *').first()).toBeAttached();
  await expect(page.locator('.project-settings')).toHaveCount(0);
  await expect(page.locator('#page-work')).toHaveCSS('padding-left', '16px');

  // 儲存列
  await page.goto(`${root}/settings/basics`);
  await page.locator('.settings-panel textarea').first().fill('說明');
  const bar = page.locator('#project-settings-save, [data-settings-save-row]').first();
  await expect(bar).toBeVisible();
  const barBox = (await bar.boundingBox())!;
  const navBox = (await page.locator('.settings-nav').boundingBox())!;
  expect(barBox.y + barBox.height).toBeLessThanOrEqual(900);
  expect(barBox.x).toBeGreaterThanOrEqual(navBox.x + navBox.width);

  // 英文
  await tokenLogin(page, server, viewer.token);
  await page.evaluate(() => localStorage.setItem('aigile-lang', 'en'));
  for (const section of SECTIONS) {
    await page.goto(`${root}/settings/${section}`);
    await ready(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect.poll(async () => (await geometry(page)).out, { message: `en ${section}` }).toEqual([]);
    const g = await geometry(page);
    near(g.head.right, g.inner.right, `en ${section} 標題列右邊`);
    expect(g.wide, `en ${section} 橫向捲動`).toBe(false);
  }
  await page.evaluate(() => localStorage.setItem('aigile-lang', 'zh'));

  // 375：分類整頁、內容整頁
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`${root}/settings`);
  await expect(page.locator('.settings-nav')).toBeVisible();
  await expect(page.locator('.project-settings')).toHaveCSS('display', 'block');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
