import { sql } from './board-helpers';
// 原 scripts/project-leader-ui-test.js（已刪）：專案負責人管自己的專案、日常待處理先給負責人
// 沒搬（舊測試保留）：專案管理頁的副標、⋯ 選單與英文；專案旁 ⚙ 按鈕；管理員 1 天內看不到、超過 1 天才出現
//（React 管理員立刻就看得到）；要你處理的紅點、排最上面、不重複列申請
import { expect, type Page } from '@playwright/test';
import { test } from './server';
import { noHScroll, ok, request, tokenLogin } from './settings-helpers';

const SECTIONS = [
  'basics',
  'repositories',
  'membership',
  'roles',
  'workflow',
  'approval-rules',
  'templates',
  'card-timing',
  'models',
  'knowledge',
];

const enc = encodeURIComponent;
const chineseLeft = (text: string) =>
  text
    .replace(/預設專案|第二專案|測試專案|劉昱志|王小明|陳大文|李小華|想幫忙測試搜尋功能/g, '')
    .match(/[一-鿿]+/g) ?? [];

async function checkSettings(page: Page, editable: boolean) {
  const sections = page.locator('.settings-nav [data-settings-section]');
  await expect(sections.first()).toBeVisible();
  // 「連線與腳本」要有開才出現（舊版藏起來、React 目前一直列著），不比
  const listed = await sections.evaluateAll(list =>
    list.map(el => (el as HTMLElement).dataset.settingsSection),
  );
  expect(listed.filter(section => section !== 'automation')).toEqual(SECTIONS);
  const tab = page.locator('.settings-nav [data-settings-section="approval-rules"]');
  await expect(tab).toContainText('核准規則');
  await tab.click();
  const methods = page.locator('[data-rule-method]');
  await expect(methods.first()).toBeVisible();
  for (const method of await methods.all()) await expect(method).toBeEnabled({ enabled: editable });
  await expect(page.locator('[data-rule-add]')).toHaveCount(editable ? 1 : 0);
}

async function openAvatarMenu(page: Page) {
  await page.locator('.av-btn:visible').first().click();
  await expect(page.locator('#av-menu')).toBeVisible();
}

test('專案負責人：後端權限、管理入口、專案設定、要你處理、英文', async ({ page, server }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    if (!localStorage.getItem('aigile-lang')) localStorage.setItem('aigile-lang', 'zh');
  });
  const join = (name: string, role: string) => ok(server, null, '/api/join', 'POST', { name, role });
  const liu = (await join('劉昱志', 'PO')).token;
  const wang = await join('王小明', 'UX');
  const chen = await join('陳大文', 'PG');
  const lee = (await join('李小華', 'QA')).token;
  const id = (p: { participant: { participantId: string } }) => p.participant.participantId;
  const assign = (p: typeof wang, projects: string[]) =>
    ok(server, liu, `/api/participants/${id(p)}/projects`, 'PUT', { projects });
  await assign(wang, ['預設專案']);
  await assign(chen, ['預設專案']);
  const second: string = (await ok(server, liu, '/api/projects', 'POST', { name: '測試專案' })).id;
  await assign(wang, ['預設專案', second]);
  await ok(server, liu, '/api/members/matrix', 'PUT', {
    changes: [{ id: id(wang), leaderOf: ['預設專案', second] }],
  });

  // A 後端權限
  const status = async (token: string, path: string, method = 'GET', body?: unknown) =>
    (await request(server, token, path, method, body)).status;
  const mine = `/api/projects/${enc('預設專案')}`;
  expect(await status(wang.token, mine, 'PATCH', { name: '預設專案二' })).toBe(200);
  expect(await status(wang.token, mine, 'PATCH', { name: '預設專案' })).toBe(200);
  for (const [token, project] of [
    [chen.token, '預設專案'],
    [wang.token, '第二專案'],
  ] as const) {
    const base = `/api/projects/${enc(project)}`;
    expect(await status(token, base, 'PATCH', { name: 'x' })).toBe(403);
    expect(await status(token, `${base}/archive`, 'POST')).toBe(403);
    expect(await status(token, `${base}/unarchive`, 'POST')).toBe(403);
  }
  expect(await status(wang.token, '/api/projects', 'POST', { name: '偷建' })).toBe(403);
  expect(
    await status(wang.token, '/api/invites', 'POST', { name: '某人', projects: ['預設專案'], ttl: '1h' }),
  ).toBe(403);
  const other = `/api/projects/${enc(second)}`;
  expect(await status(wang.token, `${other}/archive`, 'POST')).toBe(200);
  const view = await ok(server, wang.token, '/api/projects');
  expect(view.items.find((p: { id: string }) => p.id === second).archived).toBeTruthy();
  expect(view.archivedLeaders[second]).toEqual([id(wang)]);
  expect(await status(chen.token, `${other}/unarchive`, 'POST')).toBe(403);
  expect(await status(wang.token, `${other}/delete-preview`)).toBe(403);
  expect(await status(wang.token, `${other}/unarchive`, 'POST')).toBe(200);

  // 待處理：預設專案（有負責人）與第二專案（沒有）各一個加入申請；預設專案一個含腳本的技能
  for (const project of ['預設專案', '第二專案']) {
    await ok(server, liu, `/api/projects/${enc(project)}/join-settings`, 'PUT', { open: true, note: '歡迎' });
  }
  await ok(server, lee, `${mine}/join-requests`, 'POST', { note: '想幫忙測試搜尋功能' });
  await ok(server, lee, `/api/projects/${enc('第二專案')}/join-requests`, 'POST', { note: '想看看' });
  const skill = await ok(server, chen.token, `${mine}/skills`, 'POST', {
    files: [
      { path: 'SKILL.md', text: '---\nname: deploy-check\ndescription: 部署前檢查\n---\n照著做\n' },
      { path: 'scripts/run.sh', text: 'echo hi\n' },
    ],
  });
  expect(skill.status).toBe('pending');
  const requests = async () => (await ok(server, wang.token, '/api/join-requests')).items;
  expect((await requests()).map((j: { project: string }) => j.project)).toEqual(['預設專案']);

  const lead = page.locator('.wlead');
  for (const [width, height] of [
    [1280, 900],
    [375, 760],
  ] as const) {
    await page.setViewportSize({ width, height });
    const pendingId = (await requests())[0].id;
    await tokenLogin(page, server, liu, '/p/main/inbox');
    await expect(page.locator('[data-join-row]')).toHaveCount(0);
    await tokenLogin(page, server, liu, '/admin/todo');
    await expect(page.locator('.adm-todo')).toBeVisible();
    // The second project has the same applicant and no lead, so use the project name to check escalation.
    await expect(page.locator('.adm-todo')).not.toContainText(/預設專案|Default project/);
    sql(
      server,
      'UPDATE join_requests SET created_at = ? WHERE id = ?',
      new Date(Date.now() - 25 * 3600_000).toISOString(),
      pendingId,
    );
    await tokenLogin(page, server, liu, '/admin/todo');
    await expect(page.locator('.adm-todo')).toContainText(/預設專案|Default project/);
    await tokenLogin(page, server, liu, '/p/main/inbox');
    await expect(page.locator(`[data-join-row="${pendingId}"]`)).toBeVisible();
    sql(server, 'UPDATE join_requests SET created_at = ? WHERE id = ?', new Date().toISOString(), pendingId);

    // B 負責人的頭像選單 → 管理員設定 › 專案
    await tokenLogin(page, server, wang.token, '/');
    await openAvatarMenu(page);
    const admin = page.locator('#av-menu [data-av="admin"]');
    await expect(admin).toContainText('管理員設定');
    await expect(
      page.locator('#av-menu :is([data-av="admin-projects"], [data-av="lead-projects"], [data-av="perm"])'),
    ).toHaveCount(0);
    await admin.click();
    await page.locator(`${width < 900 ? '.adm-list' : '#admin-directory'} [data-adm="projects"]`).click();
    await expect(page).toHaveURL(/\/admin\/projects$/);
    await expect(page.locator('.pm-ptable')).toBeAttached();
    await expect(page.locator('[data-pm-newproj], .adm-nav [data-adm="accounts"]')).toHaveCount(0);
    expect(await noHScroll(page), `${width} 專案管理頁`).toBe(true);

    // D 專案設定
    await tokenLogin(page, server, wang.token, '/p/main/settings');
    await checkSettings(page, true);

    // E 負責人的要你處理
    await tokenLogin(page, server, wang.token, '/p/main/inbox');
    await expect(lead.locator('.lead-row')).toHaveCount(2);
    await expect(lead).toContainText(/👑 你負責的專案\s*2/);
    await expect(lead).toContainText(
      '你是「預設專案」的 leader，這些由你處理；超過 1 天沒處理，會提醒管理員。',
    );
    await expect(lead).toContainText(/加入申請：李小華[\s\S]*想加入「預設專案」[\s\S]*想幫忙測試搜尋功能/);
    await expect(lead).toContainText(/技能待核准：deploy-check[\s\S]*預設專案 · 含腳本 1 個 · 陳大文上傳/);
    expect(await noHScroll(page), `${width} 要你處理`).toBe(true);

    // 管理員：有同一個設定入口；沒有負責人的專案，申請直接給管理員
    await tokenLogin(page, server, liu, '/');
    await openAvatarMenu(page);
    await expect(page.locator('#av-menu [data-av="admin"]')).toContainText('管理員設定');
    await tokenLogin(page, server, liu, '/p/main/settings');
    await checkSettings(page, true);
    await tokenLogin(page, server, liu, '/p/second/inbox');
    await expect(lead).toContainText(/🛡 專案待處理\s*1[\s\S]*加入申請：李小華[\s\S]*想加入「第二專案」/);

    // 一般成員
    await tokenLogin(page, server, chen.token, '/p/main/messages');
    await openAvatarMenu(page);
    await expect(
      page.locator(
        '#av-menu :is([data-av="admin"], [data-av="lead-projects"], [data-av="pm-projects"], [data-av="perm"])',
      ),
    ).toHaveCount(0);
    await tokenLogin(page, server, chen.token, '/p/main/settings');
    await checkSettings(page, false);
    expect(await status(chen.token, mine, 'PATCH', { name: 'x' })).toBe(403);
  }

  // 英文
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => localStorage.setItem('aigile-lang', 'en'));
  await tokenLogin(page, server, wang.token, '/p/main/inbox');
  await expect(lead.locator('.lead-row')).toHaveCount(2);
  await expect(lead).toContainText(
    /👑 Projects you lead\s*2[\s\S]*You're the project lead of "Default project"[\s\S]*Join request: 李小華\s*wants to join "Default project" · (?:Just now|\d+ minutes? ago)[\s\S]*Reject\s*Approve[\s\S]*Skill awaiting approval: deploy-check\s*Default project · 1 script · uploaded by 陳大文 · (?:Just now|\d+ minutes? ago)\s*View\s*Approve/,
    { useInnerText: true },
  );
  expect(chineseLeft(await lead.innerText())).toEqual([]);

  // 負責人在要你處理直接核准技能、拒絕申請
  await page.evaluate(() => localStorage.setItem('aigile-lang', 'zh'));
  await tokenLogin(page, server, wang.token, '/p/main/inbox');
  await page.locator('[data-lead-skok]').click();
  await page.locator('.confirm-root [data-ok]').click();
  await expect
    .poll(async () => (await ok(server, wang.token, `/api/skills/${skill.skillId}`)).status)
    .toBe('published');
  await expect(page.locator('[data-lead-skok]')).toHaveCount(0);
  await page.locator('[data-lead-jno]').click();
  await page.locator('#jr-reason').fill('名額滿了');
  await page.locator('[data-jx="1"]').click();
  await expect.poll(async () => (await requests()).length).toBe(0);
  await expect(lead).toHaveCount(0);
});
