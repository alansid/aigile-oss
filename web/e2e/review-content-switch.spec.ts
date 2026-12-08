// 送審可以傳程式內容只剩一處可設（流程設定裡每個程式庫的「可傳程式內容」）；審查設定頁在開了流程設定時只顯示、不再有開關
import { expect } from '@playwright/test';
import { test } from './server';
import { call, setup } from './board-helpers';
import { tokenLogin } from './settings-helpers';

const PROJECT = '預設專案';
const ORIGIN = 'https://github.com/example/demo';

for (const lang of ['zh', 'en'] as const) {
  test(`review settings: no diff switch once the workflow lists repositories (${lang})`, async ({
    page,
    server,
  }) => {
    const s = await setup(server);
    const P = encodeURIComponent(PROJECT);
    await call(server, s.token, `/api/projects/${P}/repo`, 'PUT', {
      items: [{ url: ORIGIN, branch: 'main', name: 'Demo', primary: true }],
    });
    await call(server, s.token, `/api/projects/${P}/review-settings`, 'PUT', {
      cards: 'code',
      diffUpload: true,
    });
    await page.addInitScript(l => localStorage.setItem('aigile-lang', l), lang);

    // 沒開流程設定：看舊開關
    await tokenLogin(page, server, s.token, '/p/main/settings/workflow');
    const fold = page.getByTestId('review-shared');
    await expect(fold).toBeVisible({ timeout: 10000 });
    await fold.locator('summary').click();
    const panel = fold.locator('.rv-set');
    await expect(panel).toBeVisible();
    await expect(panel.locator('[data-rv-set="diffUpload"]')).toBeAttached();
    await expect(panel.locator('[data-rv-content-flow]')).toHaveCount(0);

    // 開了流程設定、程式庫關著：只顯示，改看流程設定
    const base = {
      dependsOn: [],
      skipWhen: 'never',
      approval: { required: false, count: 1, allowAuthor: false, eligibleIds: [] },
    };
    await call(server, s.token, `/api/projects/${P}/workflow`, 'PUT', {
      mode: 'configured',
      confirmProjectName: PROJECT,
      baseRevision: 0,
      flows: [
        {
          id: 'main',
          name: '交付',
          cardTypes: ['工作'],
          isDefault: true,
          emergency: false,
          steps: [
            {
              ...base,
              id: 'dev',
              name: '開發',
              action: 'develop',
              assignee: { kind: 'role', id: 'PG' },
              completion: 'manual',
            },
          ],
        },
      ],
      repositories: [
        { url: ORIGIN, canPushBranch: false, diffSource: 'local', visibility: 'lines', allowContent: false },
      ],
    });
    await page.reload();
    await expect(fold).toBeVisible({ timeout: 10000 });
    await fold.locator('summary').click();
    await expect(panel).toBeVisible();
    const flowBox = panel.locator('[data-rv-content-flow]');
    await expect(flowBox).toBeVisible();
    await expect(flowBox).toContainText(ORIGIN);
    await expect(flowBox).toContainText(lang === 'zh' ? '只列檔名與行數' : 'file names and line counts only');
    await expect(panel.locator('[data-rv-set="diffUpload"]')).toHaveCount(0);

    const view = await call(server, s.token, `/api/projects/${P}/review-settings`);
    expect(view.settings.diffUpload).toBe(false);
  });
}
