// 專案設定「基本資料」五區排版、底部雙態儲存列、唯讀權限、清空群聊移至危險操作與英文深色驗證（React 版）
import { expect } from '@playwright/test';
import { admin as adminCred, passwordLogin, react, test } from './server';
import { ok, tokenLogin } from './settings-helpers';

test('基本資料拆為五區、儲存列雙態、群聊復原與危險操作清空群聊及英文深色介面', async ({ page, server }) => {
  test.skip(!react, 'React 版專屬排版測試');
  await page.setViewportSize({ width: 1280, height: 900 });

  const admin = await server.createAdmin();
  const created = (await ok(server, admin, '/api/projects', 'POST', {
    name: '排版驗證專案',
    slug: 'basics-layout',
  })) as { id: string; slug: string };
  // 先發一則訊息，確認從「危險操作」清空群聊時仍會先預覽則數
  await ok(server, admin, '/api/messages', 'POST', {
    project: created.id,
    text: '測試群聊清空訊息',
    requestId: 'req-basics-layout-1',
  });

  await page.goto(`${server.url}/login`);
  await page.evaluate(() => localStorage.setItem('aigile-lang', 'zh'));
  await tokenLogin(page, server, admin, `/p/${created.slug || created.id}/settings/basics`);

  const panel = page.locator('.settings-panel');
  const basicsCard = panel.getByTestId('settings-section-basics');
  const visibilityCard = panel.getByTestId('settings-section-visibility');
  const columnsCard = panel.getByTestId('settings-section-columns');
  const chatCard = panel.getByTestId('settings-section-chat');
  const dangerCard = page.getByTestId('settings-section-danger');

  await expect(basicsCard).toBeVisible();
  await expect(visibilityCard).toBeVisible();
  await expect(columnsCard).toBeVisible();
  await expect(chatCard).toBeVisible();
  await expect(dangerCard).toBeVisible();

  // ① 基本資料：名稱／唯讀 API 代號／說明與雙態儲存列
  await expect(basicsCard).toContainText('最多 30 字');
  await expect(basicsCard).toContainText('不能改');
  await expect(basicsCard).toContainText('最多 40 字');
  await expect(basicsCard.locator('[data-settings-api-code]')).toContainText(created.id);

  const saveBtn = basicsCard.locator('[data-settings-save]');
  const cancelBtn = basicsCard.locator('[data-settings-cancel]');
  await expect(basicsCard).toContainText('沒有未儲存的變更');
  await expect(saveBtn).toBeDisabled();
  await expect(cancelBtn).toBeDisabled();

  await basicsCard.locator('input[name="name"]').fill('改名專案');
  await basicsCard.locator('textarea[name="description"]').fill('五區分組說明');
  await expect(basicsCard.locator('[data-unsaved-count]')).toContainText('有 2 處沒儲存');
  await expect(saveBtn).toBeEnabled();
  await expect(cancelBtn).toBeEnabled();

  await cancelBtn.click();
  await expect(basicsCard).toContainText('沒有未儲存的變更');
  await expect(basicsCard.locator('input[name="name"]')).toHaveValue('排版驗證專案');
  await expect(saveBtn).toBeDisabled();

  await basicsCard.locator('textarea[name="description"]').fill('正式儲存的說明');
  await expect(basicsCard.locator('[data-unsaved-count]')).toContainText('有 1 處沒儲存');
  await saveBtn.click();
  await expect(basicsCard).toContainText('沒有未儲存的變更');
  await expect(saveBtn).toBeDisabled();

  // ② 成員與可見度、③ 看板欄位
  await expect(visibilityCard).toContainText('目前可見度：審核');
  await expect(visibilityCard.locator('[data-project-access]')).toHaveText('管理成員與可見度');
  await expect(columnsCard.locator('[data-project-columns]')).toHaveText('編輯看板欄位');

  // ④ 群聊區只留「復原已清空的群聊」，「清空群聊」不在這裡
  await expect(chatCard.locator('[data-restore-cleared-chat]')).toHaveText('復原已清空的群聊');
  await expect(chatCard.locator('[data-clear-project-chat]')).toHaveCount(0);
  await expect(chatCard).toContainText('危險操作');

  // ⑤ 危險操作：清空群聊先預覽則數、輸入專案名稱確認並依需要完成再驗證後清空
  await dangerCard.locator('[data-clear-project-chat]').click();
  const confirm = page.locator('.confirm-root');
  await expect(confirm).toContainText('將清空 1 則訊息');
  await confirm.getByTestId('confirm-expect').fill('排版驗證專案');
  await page.getByTestId('confirm-ok').click();
  const reauth = page.locator('#device-reauth');
  if (
    await reauth
      .waitFor({ state: 'visible', timeout: 2000 })
      .then(() => true)
      .catch(() => false)
  ) {
    await reauth.locator('input[type="password"]').fill(adminCred.password);
    await page.locator('button[form="device-reauth"][type="submit"]').click();
  }
  await expect(page.locator('#toast')).toContainText('已清空群聊', { timeout: 10_000 });
  await expect(dangerCard.locator('[data-settings-archive]')).toHaveText('封存這個專案…');

  // ④ 點「復原已清空的群聊」能打開復原視窗
  await chatCard.locator('[data-restore-cleared-chat]').click();
  await expect(page.locator('.modal:visible')).toBeVisible();
  await page.keyboard.press('Escape');

  // 英文＋深色主題驗證且 1280 寬無水平溢出
  await page.evaluate(() => {
    localStorage.setItem('aigile-lang', 'en');
    document.documentElement.setAttribute('data-theme', 'dark');
  });
  await page.reload();
  await expect(basicsCard).toContainText('Basics');
  await expect(basicsCard).toContainText('No unsaved changes');
  await expect(visibilityCard).toContainText('Current visibility: Review');
  await expect(columnsCard.locator('[data-project-columns]')).toHaveText('Edit board columns');
  await expect(chatCard.locator('[data-restore-cleared-chat]')).toHaveText('Restore cleared conversations');
  await expect(dangerCard.locator('[data-clear-project-chat]')).toHaveText('Clear project chat…');
  await expect(dangerCard.locator('[data-settings-archive]')).toHaveText('Archive this project…');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('唯讀成員進基本資料只看到鎖頭提示與查看鈕，看不到儲存列、群聊復原與危險操作', async ({
  page,
  server,
}) => {
  test.skip(!react, 'React 版專屬排版測試');
  await page.setViewportSize({ width: 1280, height: 900 });

  const owner = await server.createAdmin();
  const created = (await ok(server, owner, '/api/projects', 'POST', {
    name: '唯讀排版專案',
    slug: 'basics-ro',
  })) as { id: string; slug: string };

  const password = 'view-pass-123';
  const viewer = await server.post('/api/join', {
    name: '一般成員',
    username: 'ro.member',
    password,
    passwordAgain: password,
  });
  await ok(server, owner, `/api/participants/${viewer.participant.participantId}/projects`, 'PUT', {
    projects: [created.id],
  });

  await page.addInitScript(l => localStorage.setItem('aigile-lang', l), 'zh');
  await page.goto(server.url);
  await passwordLogin(page, 'ro.member', password);
  await expect(page.getByTestId('app')).toBeVisible();
  await page.goto(`${server.url}/p/${created.slug || created.id}/settings/basics`);

  await expect(page.locator('.settings-read-only')).toContainText('只能看：要改請找專案負責人');
  const basicsCard = page.getByTestId('settings-section-basics');
  await expect(basicsCard).toContainText('唯讀排版專案');
  await expect(basicsCard).toContainText(created.id);
  await expect(basicsCard.locator('input, textarea')).toHaveCount(0);
  await expect(basicsCard.locator('[data-settings-save]')).toHaveCount(0);

  await expect(page.locator('[data-project-access]')).toHaveText('查看成員與可見度');
  await expect(page.locator('[data-project-columns]')).toHaveText('查看看板欄位');
  await expect(page.getByTestId('settings-section-chat')).toHaveCount(0);
  await expect(page.getByTestId('settings-section-danger')).toHaveCount(0);
  await expect(page.locator('[data-clear-project-chat]')).toHaveCount(0);
  await expect(page.locator('[data-settings-archive]')).toHaveCount(0);
});
