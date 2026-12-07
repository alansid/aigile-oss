// PLAT-720 截圖：只在設了 SHOTS_DIR 時跑（React），給 UX 對設計稿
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
const SETS = [
  { name: 'zh-light-1280', lang: 'zh', theme: 'light', w: 1280, h: 800 },
  { name: 'en-dark-1280', lang: 'en', theme: 'dark', w: 1280, h: 800 },
];
const FAILS: [string, string][] = [
  ['denied', 'consent_denied'],
  ['no-desktop', 'dialog_unavailable'],
  ['timeout', 'confirmation_timeout'],
];

for (const set of SETS) {
  test(`720 截圖 ${set.name}`, async ({ page, server }) => {
    test.skip(!react || !SHOTS, 'only with SHOTS_DIR on React');
    test.slow();
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.setViewportSize({ width: set.w, height: set.h });
    const token = await server.createAdmin();
    const ai = await server.post('/api/my-ais', { ...AI, name: '小幫手' }, token);
    const id = ai.participantId as string;
    let stage: 'idle' | 'waiting' | 'done' | 'fail' = 'idle';
    let code = 'consent_denied';
    let tooOld = false;
    let pickPolls = 0;
    const folders = ['D:/work/pg'];
    const now = () => new Date().toISOString();
    const state = () => ({
      ais: {
        [id]: {
          registered: stage === 'done',
          ...(stage === 'done'
            ? {
                launcherId: 'pc1',
                launcherName: 'Alan-PC',
                launcherOnline: true,
                folder: 'D:/work/new',
                tool: 'claude',
              }
            : {}),
          ...(stage === 'waiting'
            ? {
                pendingJob: {
                  id: 'ljob_1',
                  launcherId: 'pc1',
                  folder: 'D:/work/new',
                  tool: 'claude',
                  status: 'pending',
                  detail: 'awaiting_local_confirmation',
                  createdAt: now(),
                  updatedAt: now(),
                },
              }
            : {}),
        },
      },
      launchers: [
        {
          id: 'pc1',
          name: 'Alan-PC',
          platform: 'win32',
          online: true,
          capabilities: tooOld ? ['script'] : ['script', 'local-consent-v1'],
          folders,
          ais: [],
        },
      ],
      logs:
        stage === 'done'
          ? [
              {
                id: 'ljob_1',
                aiId: id,
                status: 'opened',
                connected: true,
                launcherId: 'pc1',
                createdAt: now(),
              },
            ]
          : stage === 'fail'
            ? [
                {
                  id: 'ljob_1',
                  aiId: id,
                  status: 'refused',
                  detail: code,
                  launcherId: 'pc1',
                  createdAt: now(),
                  finishedAt: now(),
                },
              ]
            : [],
    });
    await page.route('**/api/launcher', route => route.fulfill({ json: state() }));
    await page.route('**/api/launchers/pc1/folder-request', route => {
      if (route.request().method() === 'POST')
        return route.fulfill({ json: { id: 'lfr_1', status: 'pending' } });
      pickPolls++;
      if (pickPolls < 2) return route.fulfill({ json: { id: 'lfr_1', status: 'claimed' } });
      if (!folders.includes('D:/work/new')) folders.push('D:/work/new');
      return route.fulfill({ json: { id: 'lfr_1', status: 'done', folder: 'D:/work/new' } });
    });
    await page.route(`**/api/my-ais/${id}/launch`, route => {
      if (tooOld)
        return route.fulfill({
          status: 409,
          json: { error: { code: 'LAUNCHER_UPDATE_REQUIRED', message: 'Update the launcher' } },
        });
      stage = 'waiting';
      return route.fulfill({ json: { job: { id: 'ljob_1' } } });
    });
    await page.route(`**/api/my-ais/${id}/launch/ljob_1`, route => route.fulfill({ json: { ok: true } }));

    await page.addInitScript(l => localStorage.setItem('aigile-lang', l), set.lang);
    await page.emulateMedia({ colorScheme: set.theme as 'light' | 'dark' });
    await page.goto(server.url);
    await passwordLogin(page, admin.username, admin.password);
    await expect(page.getByTestId('app')).toBeVisible();
    await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), set.theme);
    await page.goto(server.url + '/my-ai');
    await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), set.theme);
    const shot = (n: string) => page.screenshot({ path: path.join(SHOTS, `${set.name}-${n}.png`) });
    const row = page.getByTestId('ai-row');
    await expect(row).toBeVisible();
    await shot('1-row-idle');
    await row.getByText('小幫手').first().click();
    const openDialog = async () => {
      await row.getByTestId('ai-more').click();
      await page.getByTestId('ai-menu-local-change').click();
      await expect(page.locator('.ma-launch-dialog')).toBeVisible();
    };
    // 啟動器太舊：按鈕變灰、寫版本與更新指令
    tooOld = true;
    await page.reload();
    await expect(row).toBeVisible();
    await openDialog();
    const dialog = page.locator('.ma-launch-dialog');
    await expect(dialog.locator('[data-launcher-update]')).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('launch-go')).toBeDisabled();
    await shot('3-fail-launcher-too-old');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    tooOld = false;
    await page.reload();
    await expect(row).toBeVisible();
    await openDialog();
    await page.getByTestId('launch-pick-folder').click();
    await expect(dialog.locator('[data-pick-note]')).toContainText(/已選擇資料夾|Folder selected/, {
      timeout: 10000,
    });
    await dialog.locator('.ui-sel-btn').last().click();
    await page.locator('.ui-sel-opt', { hasText: 'Claude Code' }).click();
    await shot('2-select');

    for (const [name, c] of [['waiting', ''] as const, ...FAILS]) {
      stage = 'idle';
      if (name === 'waiting') {
        await page.getByTestId('launch-go').click();
        await expect(page.getByTestId('launch-progress')).toContainText(/Alan-PC/);
        await page.getByTestId('launch-progress').locator('summary').click();
        await shot('4-waiting');
        stage = 'done';
        await expect(page.getByTestId('launch-progress')).toContainText(
          /已啟動並接入|Started and connected/,
          {
            timeout: 10000,
          },
        );
        await shot('5-success');
        // 回到等待，轉成失敗
        stage = 'waiting';
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
        await row.getByTestId('ai-more').click();
        await page.getByTestId('ai-menu-local-change').click();
        await page.getByTestId('launch-go').click();
        await expect(page.getByTestId('launch-progress')).toBeVisible();
        stage = 'waiting';
        continue;
      }
      code = c;
      stage = 'fail';
      await expect(dialog.getByRole('button', { name: /重試|Retry/ })).toBeVisible({ timeout: 10000 });
      await shot(`6-fail-${name}`);
      await dialog.getByRole('button', { name: /重試|Retry/ }).click();
      stage = 'idle';
      await page.getByTestId('launch-go').click();
      await expect(page.getByTestId('launch-progress')).toBeVisible();
    }
  });
}
