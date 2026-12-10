// React 版送給伺服器的路由與欄位要跟伺服器一致，不然一按就 400／悄悄沒存
import { expect } from '@playwright/test';
import { admin, passwordLogin, react, test } from './server';
import { call, openApp, requestId, setup } from './board-helpers';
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

test('api-contract: 待處理的建立專案申請顯示申請人（伺服器只回 requesterId）', async ({ page, server }) => {
  const owner = await server.createAdmin();
  const { token: member } = await server.post('/api/join', { name: '申請人小陳' });
  await call(server, owner, '/api/workspace/settings', 'PUT', { createProjects: 'approval' });
  const { id } = await call(server, member, '/api/project-creation-requests', 'POST', {
    name: 'QA 沙盒',
    reason: '跑瀏覽器測試',
    requestId: requestId(),
  });
  await openApp(page, server, '/admin');
  await expect(page.locator(`[data-project-request-pending="${id}"]`)).toContainText(
    '申請人小陳 · 跑瀏覽器測試',
  );
});

test('api-contract: 專案權限的 AI 只能選「成員」（伺服器不收 AI 唯讀）', async ({ page, server }) => {
  const s = await setup(server);
  await openApp(page, server, '/p/main/settings/basics');
  await page.locator('[data-project-access]').click();
  const role = page.locator(`[data-member-id="${s.aiId}"] [data-member-role]`);
  await expect(role).toHaveValue('member');
  expect(await role.locator('option').evaluateAll(os => os.map(o => (o as HTMLOptionElement).value))).toEqual(
    ['member'],
  );
});

test('api-contract: 知識庫「下載原檔」帶 Authorization 下載', async ({ page, server }) => {
  const s = await setup(server);
  const pj = encodeURIComponent('預設專案');
  const up = await fetch(
    `${server.url}/api/projects/${pj}/docs?name=${encodeURIComponent('請假規定.txt')}&declared=true&kb=1`,
    { method: 'POST', headers: { Authorization: `Bearer ${s.token}` }, body: '年假規定：每年十四天特休。' },
  );
  expect(up.status).toBe(201);
  await openApp(page, server, '/p/main/files?tab=kb');
  await page.locator('#kb-q').fill('特休');
  await page.locator('#kb-form').evaluate(f => (f as HTMLFormElement).requestSubmit());
  await page.locator('.kb-row', { hasText: '請假規定.txt' }).click();
  const fetched = page.waitForResponse(r => /\/docs\/doc_[^/]+$/.test(new URL(r.url()).pathname));
  const download = page.waitForEvent('download');
  await page.locator('.kb-dl-top').click();
  expect((await fetched).status()).toBe(200);
  expect((await download).suggestedFilename()).toBe('請假規定.txt');
});

test('api-contract: 次要工作區上傳訊息附件帶 X-Aigile-Workspace，檔案進這個工作區', async ({
  page,
  server,
}) => {
  await server.createAdmin();
  const { token } = await server.post('/api/auth/password', admin);
  await server.post('/api/auth/reauth', { password: admin.password }, token);
  const scoped = async (workspace: string, path: string, body: unknown) => {
    const r = await fetch(server.url + path, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Aigile-Workspace': workspace,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    expect(r.ok, `${path} ${r.status}`).toBe(true);
    return r.json();
  };
  const ws = await scoped('default', '/api/workspaces', { name: '第二區' });
  await scoped(ws.id, '/api/projects', { name: '第二區專案', slug: 'ws2', visibility: 'open' });

  await page.addInitScript(id => sessionStorage.setItem('aigile-workspace', id), ws.id);
  await page.goto(server.url);
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  await page.goto(server.url + '/p/ws2/files');
  await page.locator('[data-tb-files-tab="att"], [data-files-tab="att"]').first().click();
  const sent = page.waitForResponse(r => r.url().includes('/api/files?') && r.request().method() === 'POST');
  await page
    .locator('#att-file-input')
    .setInputFiles({ name: '第二區.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') });
  const res = await sent;
  expect(res.request().headers()['x-aigile-workspace']).toBe(ws.id);
  expect(res.status(), await res.text()).toBe(201);
  const files = await fetch(server.url + '/api/files', {
    headers: { Authorization: `Bearer ${token}`, 'X-Aigile-Workspace': ws.id },
  }).then(r => r.json());
  expect(JSON.stringify(files)).toContain('第二區.txt');
});
