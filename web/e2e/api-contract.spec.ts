// React 版送給伺服器的路由與欄位要跟伺服器一致，不然一按就 400／悄悄沒存
import { expect } from '@playwright/test';
import { admin, passwordLogin, react, test } from './server';
import { ok } from './settings-helpers';

test.skip(!react, '只驗 React 版送出的欄位');

test('api-contract: AI 接入模式存到 /api/ai-tools/transport', async ({ page, server }) => {
  const boss = await server.createAdmin();
  await page.goto(`${server.url}/login`);
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  await page.goto(`${server.url}/admin/tools`);

  const row = page.locator('.pm-setrow', { hasText: 'AI 接入模式' });
  await row.locator('.ui-sel-btn').click();
  await page.locator('.ui-sel-pop').getByText('REST', { exact: true }).click();
  const saved = page.waitForResponse(
    r => r.request().method() === 'PUT' && r.url().includes('/api/ai-tools'),
  );
  await row.getByRole('button', { name: '儲存' }).click();
  const res = await saved;
  // 曾經送到 PUT /api/ai-tools（那條只收 off 陣列）→ 400
  expect(res.status(), await res.text()).toBe(200);
  expect(new URL(res.url()).pathname).toBe('/api/ai-tools/transport');
  await expect(page.getByText('已儲存 AI 接入模式')).toBeVisible();
  const tools = (await ok(server, boss, '/api/ai-tools')) as { transport: string };
  expect(tools.transport).toBe('rest');
});

test('api-contract: 流程設定的程式庫彈窗帶主要程式庫存檔，差異來源存進流程', async ({ page, server }) => {
  const boss = await server.createAdmin();
  const pj = '/api/projects/預設專案';
  const url = 'https://github.com/org/app';
  await ok(server, boss, `${pj}/repo`, 'PUT', { items: [{ name: '', url, branch: 'main', primary: true }] });
  // 舊版流程編輯器存過一次：流程裡記了這個程式庫的審查設定（沒有分支、沒有 primary）
  const wf = (await ok(server, boss, `${pj}/workflow`)) as Record<string, unknown>;
  await ok(server, boss, `${pj}/workflow`, 'PUT', {
    mode: wf.mode,
    flows: wf.flows,
    baseRevision: wf.revision,
    repositories: [
      { url, canPushBranch: false, diffSource: 'none', allowContent: false, visibility: 'local' },
    ],
  });

  await page.goto(`${server.url}/login`);
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  await page.goto(`${server.url}/p/${encodeURIComponent('預設專案')}/settings/workflow`);
  await page.getByTestId('workflow-repos-btn').click();
  const modal = page.getByTestId('repo-editor-modal');
  await expect(modal.getByLabel('Git 網址')).toHaveValue(url);
  await expect(modal.getByLabel('主分支')).toHaveValue('main');
  await modal.locator('.ui-sel-btn').click();
  await page.locator('.ui-sel-pop').getByText('Git 遠端', { exact: true }).click();
  await modal.getByLabel('可傳程式內容').check();
  await modal.getByLabel('可推工作分支').check();

  const saved = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/repo'));
  await page.locator('button[form="repo-editor-form"]').click();
  const res = await saved;
  // 曾經只送流程裡的程式庫（沒有 primary）→ 400「程式庫格式錯誤」
  expect(res.status(), await res.text()).toBe(200);
  await expect(page.getByText('已儲存程式庫設定')).toBeVisible();

  const projects = (await ok(server, boss, '/api/projects')) as {
    items: { id: string; repositories: { url: string; branch: string; primary: boolean }[] }[];
  };
  const repos = projects.items.find(p => p.id === '預設專案')!.repositories;
  expect(repos).toEqual([expect.objectContaining({ url, branch: 'main', primary: true })]);
  // 差異來源、可傳內容、可推分支只有流程設定（PUT /workflow）會存
  const after = (await ok(server, boss, `${pj}/workflow`)) as { repositories: unknown[] };
  expect(after.repositories).toEqual([
    expect.objectContaining({ url, diffSource: 'git', allowContent: true, canPushBranch: true }),
  ]);
});
