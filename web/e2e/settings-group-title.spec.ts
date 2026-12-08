// 原 scripts/settings-group-title-ui-test.js：管理員設定、專案設定左側分組標題同一套樣式
import { expect, type Page } from '@playwright/test';
import { test } from './server';
import { noHScroll, ok, tokenLogin } from './settings-helpers';

function measure(page: Page, group: string, label: string, item: string) {
  return page.evaluate(
    ([group, label, item]) => {
      const groups = [...document.querySelectorAll<HTMLElement>(group!)].filter(g => g.offsetParent);
      const labels = groups.map(g => g.querySelector<HTMLElement>(label!)!);
      const rgb = (c: string) => {
        const x = document.createElement('canvas').getContext('2d')!;
        x.fillStyle = c;
        x.fillRect(0, 0, 1, 1);
        return [...x.getImageData(0, 0, 1, 1).data];
      };
      const bg = (el: HTMLElement | null) => {
        for (let e = el; e; e = e.parentElement) {
          const c = rgb(getComputedStyle(e).backgroundColor);
          if (c[3] === 255) return c;
        }
        return [255, 255, 255];
      };
      const lum = (c: number[]) => {
        const [r, g, b] = c.map(v => {
          const n = v / 255;
          return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      const ratio = (e: HTMLElement) => {
        const a = lum(rgb(getComputedStyle(e).color));
        const b = lum(bg(e));
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      };
      const first = [...document.querySelectorAll<HTMLElement>(item!)].find(x => x.offsetParent)!;
      const st = getComputedStyle(first);
      return {
        n: groups.length,
        size: [...new Set(labels.map(l => getComputedStyle(l).fontSize))],
        weight: [...new Set(labels.map(l => getComputedStyle(l).fontWeight))],
        contrast: Math.min(...labels.map(ratio)),
        line: groups.map(g => parseFloat(getComputedStyle(g).borderTopWidth)),
        pad: groups.map(g => parseFloat(getComputedStyle(g).paddingTop)),
        above: groups
          .slice(1)
          .map((g, i) =>
            Math.round(g.getBoundingClientRect().top - groups[i]!.getBoundingClientRect().bottom),
          ),
        item: [st.fontSize, st.minHeight],
      };
    },
    [group, label, item],
  );
}

const SETTINGS = ['.settings-nav section', 'h3', '.settings-nav a'] as const;
const ADMIN = ['.adm-group', '.adm-group-label', '.adm-li'] as const;
const setTheme = (page: Page, theme: string) =>
  page.evaluate(t => document.documentElement.setAttribute('data-theme', t), theme);

test('設定分組標題：兩個設定頁同一套樣式，淺色深色、手機、英文', async ({ page, server }) => {
  const code = (await ok(server, null, '/api/join', 'POST', { name: 'SetAdmin', role: 'PO' })).token;
  // 用裝置登入：登入碼開頁會換成裝置，下面馬上換頁會打斷交換
  const owner = (await ok(server, null, '/api/auth/code', 'POST', { code })).token;
  const project = (await ok(server, owner, '/api/projects')).items.find(
    (p: { archived?: boolean }) => !p.archived,
  );
  const root = `/p/${encodeURIComponent(project.slug)}`;
  await page.setViewportSize({ width: 1280, height: 800 });
  await tokenLogin(page, server, owner, `${root}/settings/basics`);

  for (const theme of ['light', 'dark']) {
    const results = [];
    for (const [url, selectors] of [
      [`${root}/settings/basics`, SETTINGS],
      ['/admin', ADMIN],
    ] as const) {
      await page.goto(server.url + url);
      await expect.poll(() => page.locator(selectors[0]).count()).toBeGreaterThan(2);
      await setTheme(page, theme);
      // 顏色有轉場，等量到穩定值
      await expect.poll(async () => (await measure(page, ...selectors)).contrast).toBeGreaterThanOrEqual(7);
      const x = await measure(page, ...selectors);
      results.push(x);
      expect(x.n).toBeGreaterThan(2);
      expect([x.size, x.weight]).toEqual([['13px'], ['700']]);
      expect(x.line).toEqual([0, ...Array(x.n - 1).fill(1)]);
      expect(x.pad.slice(1).every(v => v === 12)).toBe(true);
      const expectedAbove = url.includes('/settings/') ? 12 : 4;
      expect(x.above.every(v => v === expectedAbove)).toBe(true);
      expect(await noHScroll(page)).toBe(true);
    }
    expect(results[0]!.item[1]).toBe('38px');
    expect(results[1]!.item).toEqual(['14px', '36px']);
  }

  await page.evaluate(() => localStorage.setItem('aigile-lang', 'en'));
  await page.goto(`${server.url}/admin`);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('[data-adm="roles"] .adm-t')).toHaveText('Roles');
  expect(await noHScroll(page)).toBe(true);

  await page.evaluate(() => localStorage.setItem('aigile-lang', 'zh'));
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(`${server.url}${root}/settings`);
  await expect.poll(() => page.locator(SETTINGS[0]).count()).toBeGreaterThan(2);
  const m = await measure(page, ...SETTINGS);
  expect([m.size, m.weight]).toEqual([['14px'], ['700']]);
  expect(m.line.every(v => v === 0)).toBe(true);
  expect(m.above.every(v => v === 14)).toBe(true);
  expect(await noHScroll(page)).toBe(true);

  // 手機點一類進內容、再回清單
  await page.locator('.settings-nav [data-settings-section="repositories"]').click();
  await expect(page).toHaveURL(/\/settings\/repositories$/);
  await expect(page.locator('.settings-nav')).toBeHidden();
  await page.locator('.settings-mobile-back').click();
  await expect(page.locator('.settings-nav')).toBeVisible();

  await page.goto(`${server.url}/admin`);
  await expect(page.locator('.adm-group').first()).toBeAttached();
  const n = await measure(page, ...ADMIN);
  expect(n.size).toEqual(['14px']);
  expect(n.line.every(v => v === 0)).toBe(true);
  expect(await noHScroll(page)).toBe(true);
});
