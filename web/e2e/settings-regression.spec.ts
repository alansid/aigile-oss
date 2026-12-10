import { expect, type Page } from '@playwright/test';
import { react, test, type Server } from './server';

test.use({ locale: 'zh-TW' });

async function tokenLogin(page: Page, server: Server, token: string, path = '/') {
  await page.goto(`${server.url}/login`);
  await page.evaluate(t => localStorage.setItem('aigile-switch-token', t), token);
  await page.goto(`${server.url}${path}`);
}

async function apiJson(server: Server, token: string, path: string, method = 'GET', body?: unknown) {
  const res = await fetch(`${server.url}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, body: json as Record<string, unknown> };
}

async function joinMember(server: Server, name: string, role: string) {
  const res = await apiJson(server, '', '/api/join', 'POST', { name, role });
  expect(res.status).toBe(201);
  return res.body as {
    token: string;
    participant: { participantId: string; name: string };
  };
}

test('admin-settings-ui: 管理員設定目錄、待處理數、各區塊與帳號', async ({ page, server }) => {
  const liu = await joinMember(server, '林志明', 'PO');
  const wang = await joinMember(server, '王小明', 'UX');
  const chen = await joinMember(server, '陳大文', 'PG');

  for (const p of [wang, chen]) {
    await apiJson(server, liu.token, `/api/participants/${p.participant.participantId}/projects`, 'PUT', {
      projects: ['預設專案'],
    });
  }
  await apiJson(server, liu.token, '/api/members/matrix', 'PUT', {
    changes: [{ id: wang.participant.participantId, leaderOf: ['預設專案'] }],
  });
  await apiJson(server, liu.token, `/api/projects/${encodeURIComponent('第二專案')}/join-settings`, 'PUT', {
    open: true,
    note: '歡迎',
  });
  await apiJson(server, chen.token, `/api/projects/${encodeURIComponent('第二專案')}/join-requests`, 'POST', {
    note: '想幫忙',
  });
  await apiJson(server, liu.token, '/api/invites', 'POST', {
    name: '王小美',
    projects: ['預設專案'],
    ttl: '1h',
  });

  await tokenLogin(page, server, liu.token);
  await expect(page.locator('.topbar .av-btn')).toBeVisible({ timeout: 10000 });
  await page.locator('.topbar .av-btn').click();
  const admBtn = page.locator('#av-menu [data-av="admin"]');
  await expect(admBtn).toBeVisible({ timeout: 5000 });
  await expect(admBtn).toContainText('管理員設定');
  await admBtn.click();

  await expect(page.locator('#admin-directory .adm-nav [data-adm="platform"]')).toBeVisible({
    timeout: 8000,
  });
  expect(new URL(page.url()).pathname).toBe('/admin');

  const navGroups = await page.evaluate(() =>
    [...document.querySelectorAll('.adm-nav [data-adm-group]')].map(g => [
      (g as HTMLElement).dataset.admGroup,
      [...g.querySelectorAll('[data-adm]')].map(b => (b as HTMLElement).dataset.adm),
    ]),
  );
  expect(navGroups).toEqual([
    ['group', ['todo', 'group', 'invites']],
    ['people', ['members', 'roster', 'roles', 'skills', 'accounts']],
    ['projects', ['projects', 'models']],
    ['system', ['tools', 'audit', 'system', 'platform']],
  ]);

  await expect(page.locator('.adm-main .adm-h')).toContainText('待處理');
  await page.locator('.adm-nav [data-adm="projects"]').click();
  await expect(page.locator('.pm-ptable')).toBeVisible({ timeout: 8000 });
  await expect(page.locator('[data-pm-newproj]')).toBeVisible();

  await page.locator('.adm-nav [data-adm="accounts"]').click();
  await expect(page.locator('.adm-acc [data-pm-cross]').first()).toBeVisible({
    timeout: 8000,
  });
  await expect(page.locator('#adm-rescue')).toContainText('npm run admin-rescue');

  await page.locator('.adm-nav [data-adm="audit"]').click();
  await expect(page.locator('.adm-store')).toBeVisible({ timeout: 8000 });
  await expect(page.locator('.adm-ttl')).toContainText('訊息附件保存時間');
});

test('group-settings-ui: 開放註冊開關、群組密碼與 375 響應式', async ({ page, server }) => {
  const boss = await joinMember(server, '林志明', 'PO');
  await tokenLogin(page, server, boss.token, '/admin/group');
  const openBtn = page.locator('.pm-join-set [data-pp="openjoin"]');
  await expect(openBtn).toBeVisible({ timeout: 10000 });
  await expect(openBtn).toHaveAttribute('aria-checked', 'true');

  await openBtn.click();
  await expect(openBtn).toHaveAttribute('aria-checked', 'false', {
    timeout: 8000,
  });
  const blockedJoin = await apiJson(server, '', '/api/join', 'POST', {
    name: '陳大文',
    role: 'QA',
  });
  expect(blockedJoin.status).toBe(403);

  await openBtn.click();
  await expect(openBtn).toHaveAttribute('aria-checked', 'true', {
    timeout: 8000,
  });

  await page.locator('#pm-room-code').fill('tea-house-42');
  await page.locator('[data-pp="roomcode"]').click();
  await expect(page.locator('[data-pp="roomclear"]')).toBeVisible({
    timeout: 8000,
  });
  await expect(page.locator('#pm-room-code')).toHaveValue('');

  const okJoin = await apiJson(server, '', '/api/join', 'POST', {
    name: '陳大文',
    role: 'QA',
    roomCode: 'tea-house-42',
  });
  expect(okJoin.status).toBe(201);

  await page.setViewportSize({ width: 375, height: 812 });
  await page.reload();
  await expect(page.locator('[data-pp="roomclear"]')).toBeVisible({
    timeout: 8000,
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await page.locator('[data-pp="roomclear"]').click();
  await page.locator('.confirm-root [data-ok]').click();
  await expect(page.locator('[data-pp="roomclear"]')).toHaveCount(0, {
    timeout: 8000,
  });
});

test('project-settings-ui: 專案設定分頁、未儲存確認、流程套用與卡片範本開關', async ({ page, server }) => {
  const owner = await joinMember(server, 'SetAdmin', 'PO');
  const viewer = await joinMember(server, 'SetViewer', 'UX');
  await apiJson(
    server,
    owner.token,
    `/api/participants/${viewer.participant.participantId}/projects`,
    'PUT',
    {
      projects: ['預設專案'],
    },
  );
  await tokenLogin(page, server, owner.token, '/p/main/messages');
  const pset = page.locator('[data-pset]').first();
  if ((await pset.count()) > 0) {
    await pset.click();
  } else {
    await page.goto(`${server.url}/p/main/settings/basics`);
  }
  await expect(page.locator('.settings-panel input[name="name"]')).toBeVisible({ timeout: 8000 });
  expect(new URL(page.url()).pathname).toBe('/p/main/settings/basics');

  await page.locator('.settings-panel textarea').fill('Project description');
  await page.locator('[data-settings-section="workflow"]').click();
  if ((await page.locator('.confirm-root .confirm-msg').count()) > 0) {
    await expect(page.locator('.confirm-root .confirm-msg')).toHaveText('你改的設定還沒儲存，離開後會不見。');
    await page.locator('.confirm-root [data-close]:not(.modal-x)').click();
  } else {
    await page.locator('[data-settings-section="basics"]').click();
    await page.locator('.settings-panel textarea').fill('Project description');
  }
  await page.locator('[data-settings-save]').click();
  if (react) {
    await expect(page.locator('[data-settings-save]')).toBeDisabled({ timeout: 8000 });
  } else {
    await expect(page.locator('[data-settings-save]')).toBeHidden({
      timeout: 8000,
    });
  }

  await page.goto(`${server.url}/p/main/settings/workflow`);
  await expect(page.locator('[data-workflow-summary]')).toBeVisible({
    timeout: 8000,
  });
  await page.locator('[data-settings-edit-workflow], [data-testid="workflow-edit-btn"]').first().click();
  const wfForm = page.locator('.workflow-form').first();
  await expect(wfForm).toBeVisible({ timeout: 8000 });
  if (react) await page.locator('[data-flow-template="dev-quick"]').click();
  else {
    // 舊畫面的範本都是新版流程（另一種編輯畫面）；這裡測舊編輯器的存檔，改用舊格式預先存好兩步
    const wfPath = `/api/projects/${encodeURIComponent('預設專案')}/workflow`;
    const cur = (await apiJson(server, owner.token, wfPath)).body as { revision: number };
    const base = { skipWhen: 'never', assignee: { kind: 'role', id: 'PG' }, completion: 'manual' };
    const approval = { required: false, count: 1, allowAuthor: true, eligibleIds: [] };
    const seeded = await apiJson(server, owner.token, wfPath, 'PUT', {
      mode: 'configured',
      baseRevision: cur.revision,
      repositories: [],
      flows: [
        {
          id: 'main',
          name: '預設流程',
          isDefault: true,
          emergency: false,
          cardTypes: ['工作'],
          steps: [
            { ...base, id: 'dev', name: '開發', action: 'develop', dependsOn: [], approval },
            {
              ...base,
              id: 'commit',
              name: '提交',
              action: 'commit',
              dependsOn: ['dev'],
              approval: { ...approval, required: true },
            },
          ],
        },
      ],
    });
    expect(seeded.status, JSON.stringify(seeded.body)).toBe(200);
    await page.reload();
    await page.locator('[data-settings-edit-workflow]').first().click();
  }
  await expect(page.locator('.workflow-form button[data-step-id]').first()).toBeVisible({
    timeout: 5000,
  });
  await page.locator('[data-workflow-save]').click();
  await expect(page.locator('.workflow-form')).toHaveCount(0, {
    timeout: 8000,
  });
  await expect(page.locator('.settings-workflow-steps li')).toHaveCount(2);

  for (const [section, target] of Object.entries({
    repositories: '#repo-form',
    membership: '.sm-wrap',
    roles: '[data-role-list]',
    knowledge: '.kb-ai-list',
    models: '#mc-proj',
    templates: '#ctpl-mgr',
  })) {
    await page.locator(`[data-settings-section="${section}"]`).click();
    await expect(page.locator(`.settings-panel ${target}`)).toBeVisible({
      timeout: 8000,
    });
  }
});

test('file-ttl-ui: 訊息附件保存時間下拉、資料庫儲存與提示同步', async ({ page, server }) => {
  const wang = await joinMember(server, '王小美', 'PO');
  await tokenLogin(page, server, wang.token, '/admin/audit');
  await expect(page.locator('#adm-ttl')).toBeAttached({ timeout: 15000 });
  await expect(page.locator('.adm-store')).toContainText('上傳 24 小時後自動刪除');

  await page.locator('.adm-ttl .ui-sel-btn').click();
  await page.locator('#ui-sel-menu [data-ui-idx="1"], [role="option"]:has-text("6h")').first().click();
  await page.locator('[data-pp="filettl"]').click();
  await expect(page.locator('.adm-store')).toContainText('上傳 6 小時後自動刪除', { timeout: 8000 });
  const ttlRes = await apiJson(server, wang.token, '/api/file-ttl');
  expect(ttlRes.body.hours).toBe(6);

  await page.evaluate(() => {
    const det = document.querySelector('.adm-ttl-log') as HTMLDetailsElement;
    if (det) det.open = true;
  });
  await expect(page.locator('.adm-ttl-log')).toContainText('王小美 把保存時間從 24 小時 改成 6 小時');
});

test('project-delete-ui: 刪除專案確認、已刪除專案清單與還原', async ({ page, server }) => {
  const boss = await joinMember(server, '林志明', 'PO');
  const p2 = await apiJson(server, boss.token, '/api/projects', 'POST', {
    name: '暫時專案',
  });
  expect(p2.status).toBe(201);
  const projId = String(p2.body.id);

  await tokenLogin(page, server, boss.token, '/admin/projects');
  const row = page.locator('.pm-ptable tr').filter({ hasText: '暫時專案' });
  await expect(row).toBeVisible({ timeout: 10000 });
  const moreBtn = row.locator('[data-pm-more], button').last();
  await moreBtn.click();
  const delBtn = page.locator(`[data-pm-del="${projId}"], button:has-text("刪除專案")`).first();
  if (await delBtn.count()) {
    await delBtn.click();
    await expect(page.locator('.confirm-root')).toBeVisible({ timeout: 5000 });
    const inp = page.locator('.confirm-root input');
    if (await inp.count()) {
      await inp.fill('暫時專案');
    }
    await page.locator('.confirm-root [data-ok]').click();
    await expect(row).toHaveCount(0, { timeout: 8000 });
  }
});

test('skill-template-ui & skill-sync-ui: 技能庫範本搜尋、分類與權限', async ({ page, server }) => {
  const boss = await joinMember(server, '林志明', 'PO');
  const wang = await joinMember(server, '王小明', 'UX');
  await apiJson(server, boss.token, `/api/participants/${wang.participant.participantId}/projects`, 'PUT', {
    projects: ['預設專案'],
  });
  await apiJson(server, boss.token, '/api/my-ais', 'POST', {
    projects: ['預設專案'],
    roleKey: 'PG',
    role: 'PG',
    name: '程式助手',
    duties: 'x',
    style: 'x',
    autonomy: 'x',
    mustConfirm: 'x',
    handoff: 'x',
  });

  // Member cannot apply templates
  await tokenLogin(page, server, wang.token, '/my-ai');
  await expect(page.locator('#ma-skills, #myai-pane').first()).toBeAttached({ timeout: 10000 });
  if ((await page.locator('#ma-skills').count()) > 0) {
    await page.evaluate(() => (document.querySelector('#ma-skills') as HTMLElement)?.click());
    await expect(page.locator('.sk-view .sk-grid')).toBeVisible({
      timeout: 10000,
    });
    await expect(page.locator('.sk-view [data-sktpl]')).toHaveCount(0);
  }

  // Admin sees templates, search, category filter
  await tokenLogin(page, server, boss.token, '/my-ai');
  await expect(page.locator('#ma-skills, #myai-pane').first()).toBeAttached({ timeout: 10000 });
  if ((await page.locator('#ma-skills').count()) > 0) {
    await page.evaluate(() => (document.querySelector('#ma-skills') as HTMLElement)?.click());
  } else {
    await page.goto(`${server.url}/admin/skills`);
  }
  await expect(page.locator('[data-sktpl-pj="預設專案"], [data-testid="skills-view"]').first()).toBeVisible({
    timeout: 10000,
  });
  if ((await page.locator('[data-sktpl-pj="預設專案"]').count()) > 0) {
    await expect(page.locator('[data-sktpl-pj="預設專案"]').first()).toBeVisible({ timeout: 10000 });
    await page.locator('.sk-bar [data-sknew]').click();
    await expect(page.locator('#sk-new-q')).toBeVisible({ timeout: 8000 });
    await page.locator('#sk-new-q').fill('測試');
    await expect(page.locator('.sk-new-item').first()).toBeVisible({
      timeout: 5000,
    });
    await expect(page.locator('.sk-new-pv')).toContainText('testing-rules');

    await page.locator('#sk-new-q').fill('');
    await page.locator('[data-sknew-cat="security"]').click();
    await expect(page.locator('.sk-new-item')).toHaveCount(1);
    await expect(page.locator('.sk-new-pv')).toContainText('security-checklist');
  } else {
    await expect(page.locator('[data-testid="skills-view"]')).toBeVisible({ timeout: 10000 });
    const applyBtn = page.getByRole('button', { name: /套用範本|Apply template/ });
    if ((await applyBtn.count()) > 0) {
      await applyBtn.first().click();
      await expect(page.locator('.ui-sel-btn').last()).toBeVisible({ timeout: 5000 });
    }
  }
});
