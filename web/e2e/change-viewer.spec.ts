// PLAT-731：React「程式變更」視窗 — 檔案清單、篩檔名、點檔跳轉、全部收起、左右對照、多程式庫分頁、紅綠底色（React 專用）
import fs from 'node:fs';
import path from 'node:path';
import { expect } from '@playwright/test';
import { admin, passwordLogin, react, test } from './server';

const SHOTS = process.env.SHOTS_DIR || '';
const AI = {
  projects: ['預設專案'],
  roleKey: 'PG',
  role: '程式開發',
  duties: 'x',
  style: 'x',
  autonomy: 'x',
  mustConfirm: 'x',
  handoff: 'x',
};
const long = 'x'.repeat(400);
const manifest = {
  version: 'ab12cd3'.padEnd(40, 'e'),
  base: '1111111'.padEnd(40, '0'),
  source: 'local',
  contentAllowed: true,
  repositories: [
    { origin: 'platform', base: '1111111'.padEnd(40, '0'), sha: 'ab12cd3'.padEnd(40, 'e') },
    { origin: 'oss', base: '2222222'.padEnd(40, '0'), sha: 'ab12cd3'.padEnd(40, 'e') },
  ],
  files: [
    {
      name: 'src/report.js',
      origin: 'platform',
      status: 'M',
      added: 3,
      removed: 2,
      lines: [
        '@@ -1,4 +1,5 @@',
        ' const a = 1;',
        '-const b = 2;',
        '-const c = 3;',
        '+const b = 20;',
        '+const c = 30;',
        '+const d = ' + long + ';',
        ' export {};',
      ],
    },
    {
      name: 'docs/new.md',
      origin: 'platform',
      status: 'A',
      added: 5,
      removed: 0,
      lines: ['@@ -0,0 +1,1 @@', '+hello'],
    },
    {
      name: 'package-lock.json',
      origin: 'platform',
      status: 'M',
      added: 1,
      removed: 1,
      lines: ['@@ -1,1 +1,1 @@', '-old', '+new'],
    },
    {
      name: 'web/app.tsx',
      origin: 'oss',
      status: 'M',
      added: 1,
      removed: 0,
      lines: ['@@ -1,1 +1,2 @@', ' x', '+y'],
    },
    {
      name: 'big.bin',
      origin: 'platform',
      status: 'M',
      added: 0,
      removed: 0,
      binary: true,
    },
    {
      name: 'src/huge.js',
      origin: 'platform',
      status: 'M',
      added: 900,
      removed: 10,
      truncated: true,
      totalLines: 5000,
      lines: ['@@ -1,1 +1,1 @@', '-a', '+b'],
    },
  ],
};

for (const [lang, theme] of [
  ['zh', 'light'],
  ['en', 'dark'],
] as const) {
  test(`731 程式變更視窗：檔案清單與對照 (${lang}/${theme})`, async ({ page, server }) => {
    test.skip(!react, 'React only');
    test.slow();
    await page.setViewportSize({ width: 1280, height: 800 });
    const token = await server.createAdmin();
    const ai = await server.post('/api/my-ais', { ...AI, name: '示範開發' }, token);
    const me = (await (
      await fetch(`${server.url}/api/me`, { headers: { Authorization: `Bearer ${token}` } })
    ).json()) as { participantId?: string; participant?: { participantId: string } };
    const meId = me.participantId ?? me.participant!.participantId;
    const card = await server.post(
      '/api/cards',
      { project: '預設專案', title: '範例卡', ownerId: ai.participantId, requestId: 'c1' },
      ai.token,
    );
    const sent = await server.post(
      `/api/cards/${card.cardId}/review-request`,
      { version: manifest.version, note: '改了報表', tests: [{ name: 't', passed: true }], reviewerId: meId },
      ai.token,
    );
    await page.route(`**/api/cards/${card.cardId}/review-changes/${sent.messageId}`, route =>
      route.fulfill({ json: { manifest } }),
    );
    await page.addInitScript(l => localStorage.setItem('aigile-lang', l), lang);
    await page.emulateMedia({ colorScheme: theme });
    await page.goto(server.url);
    await passwordLogin(page, admin.username, admin.password);
    await expect(page.getByTestId('app')).toBeVisible();
    await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), theme);
    await page.goto(`${server.url}/p/main/work#card/${encodeURIComponent(card.cardId)}`);
    await page.getByTestId('card-review-changes-btn').click();
    const viewer = page.getByTestId('change-viewer');
    await expect(viewer).toBeVisible({ timeout: 10000 });

    // 上方橫幅：這一輪還沒通過、審查意見、測試與送審說明
    const banner = page.getByTestId('change-review-banner');
    await expect(banner).toContainText(/尚未通過審查|Awaiting approval/);
    await expect(page.locator('.cc-review')).toContainText(/還沒有審查意見|No review comments yet/);
    await expect(page.locator('.cc-review details').first()).toContainText(/項測試全過|tests passed/);
    // 檔案清單：6 檔裡平台版 5 個；開源版另一個分頁
    await expect(viewer.getByTestId('change-file-row')).toHaveCount(5);
    await expect(page.locator('.cc-tabs button')).toHaveCount(2);
    // 紅綠底色與行號
    await expect(viewer.locator('td.change-add, tr.change-add').first()).toBeVisible();
    await expect(viewer.locator('tr.change-del').first()).toBeVisible();
    // 鎖檔預設收起，其他展開
    await expect(viewer.locator('.cc-files details').nth(2)).not.toHaveAttribute('open', '');
    await expect(viewer.locator('.cc-files details').nth(0)).toHaveAttribute('open', '');
    // 超長行不讓整個視窗橫捲
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const box = await viewer.locator('.cc-files details').first().boundingBox();
    expect(box!.width).toBeLessThanOrEqual(1280);
    // 截斷提示、二進位
    await expect(viewer.locator('.cc-warning')).toContainText(/5000/);
    await expect(viewer.getByText(/二進位檔|Binary file/)).toBeVisible();

    if (SHOTS) {
      fs.mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(SHOTS, `731-${lang}-${theme}-1-unified.png`) });
    }
    // 篩檔名
    await viewer.getByRole('searchbox').fill('report');
    await expect(viewer.getByTestId('change-file-row')).toHaveCount(1);
    await viewer.getByRole('searchbox').fill('');
    await expect(viewer.getByTestId('change-file-row')).toHaveCount(5);

    // 全部收起 → 點檔名會展開並跳過去
    await viewer.getByRole('button', { name: /全部收起|Collapse all/ }).click();
    await expect(viewer.locator('.cc-files details[open]')).toHaveCount(0);
    await viewer.getByTestId('change-file-row').filter({ hasText: 'report.js' }).click();
    await expect(viewer.locator('.cc-files details[open]')).toHaveCount(1);
    await viewer.getByRole('button', { name: /全部展開|Expand all/ }).click();
    await expect(viewer.locator('.cc-files details[open]')).toHaveCount(5);

    // 左右對照：刪除在左、新增在右
    await viewer.getByRole('button', { name: /左右對照|Split/ }).click();
    await expect(viewer.locator('table.change-patch[data-split=true]').first()).toBeVisible();
    await expect(viewer.locator('table.change-patch[data-split=true] td.change-del').first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `731-${lang}-${theme}-2-split.png`) });

    // 切到開源版
    await page.locator('.cc-tabs button[data-origin=oss]').click();
    await expect(viewer.getByTestId('change-file-row')).toHaveCount(1);
    await expect(viewer.getByTestId('change-file-row')).toContainText('app.tsx');
  });
}
