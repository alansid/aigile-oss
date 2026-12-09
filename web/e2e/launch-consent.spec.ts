// PLAT-720：在電腦上跑 — 網頁選新資料夾、第一次綁定等電腦確認、失敗寫原因＋複製診斷（React）
import { expect } from '@playwright/test';
import { admin, passwordLogin, react, test } from './server';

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

test('720 舊啟動器不可送出，顯示版本和可複製升級指令', async ({ page, server }, testInfo) => {
  test.skip(!react, 'React launcher UI');
  const token = await server.createAdmin();
  const ai = await server.post('/api/my-ais', { ...AI, name: '舊版測試' }, token);
  const id = ai.participantId as string;
  let upgraded = false;
  await page.route('**/api/launcher', route =>
    route.fulfill({
      json: {
        ais: { [id]: { registered: true, launcherId: 'pc1', folder: 'D:/work/a', tool: 'claude' } },
        launchers: [
          {
            id: 'pc1',
            name: 'Alan-PC',
            platform: 'win32',
            online: true,
            capabilities: upgraded ? ['local-consent-v1'] : [],
            folders: ['D:/work/a'],
            upgradeFailure: { current: '1.4.4', error: 'npm_failed' },
          },
        ],
        logs: [],
      },
    }),
  );
  await page.goto(server.url);
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  await page.goto(server.url + '/my-ai');
  const row = page.getByTestId('ai-row');
  await row.getByTestId('ai-more').click();
  await page.getByTestId('ai-menu-local-change').click();
  const dialog = page.locator('.ma-launch-dialog');
  await expect(dialog.locator('[data-launcher-update]')).toContainText('1.4.4');
  await expect(dialog.locator('[data-launcher-update]')).toContainText('1.4.5');
  await expect(dialog.locator('[data-launcher-update] code')).toContainText('npx --yes aigile-cli@1.4.8');
  await expect(dialog.locator('[data-launcher-update] button')).toBeVisible();
  await expect(page.getByTestId('launch-go')).toBeDisabled();
  await expect(page.getByTestId('launch-pick-folder')).toBeDisabled();
  await page.screenshot({ path: testInfo.outputPath('720-old-launcher.png') });
  upgraded = true;
  await expect(page.getByTestId('launch-go')).toBeEnabled({ timeout: 12000 });
  await expect(dialog.locator('[data-launcher-update]')).toHaveCount(0);
});

test('720 補拍我的 AI 等待、執行、失敗與停止畫面', async ({ page, server }, testInfo) => {
  test.skip(!react, 'React launcher UI');
  await page.setViewportSize({ width: 1280, height: 800 });
  const token = await server.createAdmin();
  const ai = await server.post('/api/my-ais', { ...AI, name: '小幫手' }, token);
  const id = ai.participantId as string;
  let stage: 'waiting' | 'running' | 'failed' = 'waiting';
  await page.route('**/api/my-ais', async route => {
    const response = await route.fetch();
    const body = await response.json();
    if (stage === 'running') {
      body.items = body.items.map((item: { participantId: string }) =>
        item.participantId === id
          ? { ...item, lastSeenAt: new Date().toISOString(), working: '處理工作' }
          : item,
      );
    }
    await route.fulfill({ response, json: body });
  });
  await page.route('**/api/launcher', route =>
    route.fulfill({
      json: {
        ais: {
          [id]:
            stage === 'waiting'
              ? {
                  registered: true,
                  launcherName: 'Alan-PC',
                  pendingJob: { id: 'job', detail: 'awaiting_local_confirmation' },
                }
              : stage === 'running'
                ? {
                    registered: true,
                    launcherName: 'Alan-PC',
                    launcherOnline: true,
                    folder: 'D:/work/a',
                    runningSince: new Date(Date.now() - 60000).toISOString(),
                    window: { online: true, canStop: true, launcherName: 'Alan-PC' },
                  }
                : { registered: false },
        },
        launchers: [
          {
            id: 'pc1',
            name: 'Alan-PC',
            online: true,
            platform: 'win32',
            capabilities: ['local-consent-v1'],
            folders: ['D:/work/a'],
            ais: [],
          },
        ],
        logs:
          stage === 'failed'
            ? [
                {
                  id: 'job',
                  aiId: id,
                  launcherId: 'pc1',
                  launcherName: 'Alan-PC',
                  status: 'refused',
                  detail: 'dialog_unavailable',
                  createdAt: new Date().toISOString(),
                },
              ]
            : [],
      },
    }),
  );
  await page.goto(server.url);
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  await page.goto(server.url + '/my-ai');
  const row = page.getByTestId('ai-row');
  await expect(row).toContainText('等待電腦本人確認');
  await page.screenshot({ path: testInfo.outputPath('720-row-waiting.png') });
  stage = 'running';
  await page.reload();
  await expect(row).toContainText('做事中');
  await page.screenshot({ path: testInfo.outputPath('720-row-running.png') });
  await row.getByTestId('ai-action').click();
  await expect(page.getByTestId('stop-wrap')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('720-stop.png') });
  await page.keyboard.press('Escape');
  await row.getByTestId('ai-more').click();
  await page.getByTestId('ai-menu-force-stop').click();
  await expect(page.getByTestId('fs-go')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('720-force-stop.png') });
  await page.keyboard.press('Escape');
  stage = 'failed';
  await page.reload();
  await expect(row).toContainText('Alan-PC 沒有可彈出視窗');
  await page.screenshot({ path: testInfo.outputPath('720-row-failed.png') });
});

for (const lang of ['zh', 'en']) {
  test(`720 選資料夾、等電腦確認、被拒絕看得到原因 (${lang})`, async ({ page, server }, testInfo) => {
    test.skip(!react, 'React launcher UI');
    const token = await server.createAdmin();
    const ai = await server.post('/api/my-ais', { ...AI, name: '小幫手' }, token);
    const id = ai.participantId as string;
    const folders = ['D:/work/a'];
    let stage: 'idle' | 'waiting' | 'denied' = 'idle';
    let pickPolls = 0;
    const base = (extra: object = {}) => ({
      ais: {
        [id]: {
          registered: stage === 'waiting',
          ...(stage === 'waiting'
            ? {
                pendingJob: {
                  id: 'ljob_1',
                  launcherId: 'pc1',
                  folder: 'D:/work/new',
                  tool: 'claude',
                  status: 'pending',
                  detail: 'awaiting_local_confirmation',
                  createdAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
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
          capabilities: ['script', 'local-consent-v1'],
          folders,
          ais: [],
        },
      ],
      logs:
        stage === 'denied'
          ? [
              {
                id: 'ljob_1',
                aiId: id,
                status: 'refused',
                detail: 'consent_denied',
                launcherId: 'pc1',
                launcherName: 'Alan-PC',
                createdAt: new Date().toISOString(),
                finishedAt: new Date().toISOString(),
              },
            ]
          : [],
      ...extra,
    });
    await page.route('**/api/launcher', route => route.fulfill({ json: base() }));
    await page.route('**/api/launchers/pc1/folder-request', route => {
      if (route.request().method() === 'POST')
        return route.fulfill({ json: { id: 'lfr_1', status: 'pending' } });
      pickPolls++;
      if (pickPolls < 2) return route.fulfill({ json: { id: 'lfr_1', status: 'claimed' } });
      folders.push('D:/work/new');
      return route.fulfill({ json: { id: 'lfr_1', status: 'done', folder: 'D:/work/new' } });
    });
    await page.route(`**/api/my-ais/${id}/launch`, route => {
      stage = 'waiting';
      return route.fulfill({ json: { job: { id: 'ljob_1' } } });
    });

    await page.addInitScript(l => localStorage.setItem('aigile-lang', l), lang);
    await page.goto(server.url);
    await passwordLogin(page, admin.username, admin.password);
    await expect(page.getByTestId('app')).toBeVisible();
    await page.goto(server.url + '/my-ai');
    const row = page.getByTestId('ai-row');
    await row.getByText('小幫手').first().click();
    await row.getByTestId('ai-more').click();
    await page.getByTestId('ai-menu-local-change').click();
    const dialog = page.locator('.ma-launch-dialog');
    await expect(dialog).toBeVisible();

    // 選資料夾由電腦端彈視窗；選好後下拉出現新資料夾
    await page.getByTestId('launch-pick-folder').click();
    await expect(dialog.locator('[data-pick-note]')).toContainText(/已選擇資料夾|Folder selected/, {
      timeout: 10000,
    });
    await expect(dialog.locator('[data-folder-path]')).toContainText('new');

    // 還沒選工具不能送出；選了之後，因為是新綁定，按鈕改成「送出，等電腦確認」
    await expect(page.getByTestId('launch-go')).toBeDisabled();
    await dialog.locator('.ui-sel-btn').last().click();
    await page.locator('.ui-sel-opt', { hasText: 'Claude Code' }).click();
    await expect(dialog.locator('[data-consent-notice]')).toBeVisible();
    await expect(page.getByTestId('launch-go')).toContainText(
      /送出，等電腦確認|Send and wait for confirmation/,
    );
    await page.getByTestId('launch-go').click();

    // 等電腦本人按允許
    const progress = page.getByTestId('launch-progress');
    await expect(progress).toContainText(/請在電腦上按允許或拒絕|Allow or deny on the computer/);
    await expect(progress).toContainText(/Alan-PC/);
    const bodyBox = await progress.boundingBox();
    const footerBox = await dialog.locator('footer').boundingBox();
    expect(footerBox!.y).toBeGreaterThanOrEqual(bodyBox!.y + bodyBox!.height - 1);
    if (lang === 'zh') await page.screenshot({ path: testInfo.outputPath('720-progress-waiting.png') });

    // 等待中按 Esc 關視窗＝取消這次請求，不能讓電腦端之後還啟動
    const cancelled = page.waitForRequest(
      r => r.method() === 'DELETE' && r.url().includes(`/api/my-ais/${id}/launch/ljob_1`),
    );
    await page.route(`**/api/my-ais/${id}/launch/ljob_1`, route => route.fulfill({ json: { ok: true } }));
    await page.keyboard.press('Escape');
    await cancelled;
    await expect(dialog).toHaveCount(0);
    await row.getByTestId('ai-more').click();
    await page.getByTestId('ai-menu-local-change').click();
    await expect(dialog).toBeVisible();
    await page.getByTestId('launch-go').click();
    await expect(progress).toContainText(/Alan-PC/);

    // 電腦拒絕：網頁寫原因＋下一步，附複製診斷
    stage = 'denied';
    await expect(progress).toContainText(/你在 Alan-PC 上拒絕了|You denied it on Alan-PC/, {
      timeout: 10000,
    });
    if (lang === 'zh') await page.screenshot({ path: testInfo.outputPath('720-progress-failed.png') });
    await expect(dialog.getByRole('button', { name: /複製診斷|Copy diagnostics/ })).toBeVisible();
    await dialog.getByRole('button', { name: /重試|Retry/ }).click();
    await expect(page.getByTestId('launch-go')).toBeVisible();
  });
}

test('720 延遲回應：送出中不能關；進度畫面剛開就關也會取消', async ({ page, server }) => {
  test.skip(!react, 'React launcher UI');
  const token = await server.createAdmin();
  const ai = await server.post('/api/my-ais', { ...AI, name: '小幫手' }, token);
  const id = ai.participantId as string;
  let sent = false;
  let releaseLaunch: () => void = () => {};
  let releaseState: () => void = () => {};
  let holdState = false;
  const state = () => ({
    ais: { [id]: { registered: true, launcherId: 'pc1', folder: 'D:/work/a', tool: 'claude' } },
    launchers: [
      {
        id: 'pc1',
        name: 'Alan-PC',
        platform: 'win32',
        online: true,
        capabilities: ['script', 'local-consent-v1'],
        folders: ['D:/work/a'],
        ais: [],
      },
    ],
    logs: [],
  });
  await page.route('**/api/launcher', async route => {
    if (holdState) await new Promise<void>(r => (releaseState = r));
    return route.fulfill({ json: state() });
  });
  await page.route(`**/api/my-ais/${id}/launch`, async route => {
    await new Promise<void>(r => (releaseLaunch = r));
    sent = true;
    return route.fulfill({ json: { job: { id: 'ljob_9' } } });
  });
  let deleted = 0;
  await page.route(`**/api/my-ais/${id}/launch/ljob_9`, route => {
    deleted++;
    return route.fulfill({ json: { ok: true } });
  });

  await page.addInitScript(l => localStorage.setItem('aigile-lang', l), 'zh');
  await page.goto(server.url);
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  await page.goto(server.url + '/my-ai');
  const row = page.getByTestId('ai-row');
  await row.getByText('小幫手').first().click();
  await row.getByTestId('ai-more').click();
  await page.getByTestId('ai-menu-local-change').click();
  const dialog = page.locator('.ma-launch-dialog');
  await dialog.locator('.ui-sel-btn').last().click();
  await page.locator('.ui-sel-opt', { hasText: 'Claude Code' }).click();

  // POST 還沒回來：Esc 不會關，取消鈕也灰掉
  await page.getByTestId('launch-go').click();
  await expect(page.getByTestId('launch-go')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeDisabled();

  // 回來後進進度畫面；第一次讀狀態還沒回來就 Esc，也要送取消
  holdState = true;
  releaseLaunch();
  await expect(page.getByTestId('launch-progress')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect.poll(() => deleted).toBe(1);
  expect(sent).toBe(true);
  holdState = false;
  releaseState();
  await expect(dialog).toHaveCount(0);
});
