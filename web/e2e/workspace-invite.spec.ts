// 原 scripts/workspace-invite-ui-test.js：邀請清單、受邀頁、設定帳密後加入指定專案與唯讀權限
import { expect, type Page } from '@playwright/test';
import { react, test } from './server';
import { ok, tokenLogin } from './settings-helpers';

test.use({ env: { ROOM_CODE: 'room-code-1' } });

/** 舊版是原生下拉，React 是自訂下拉；回傳選到的值 */
async function choose(page: Page, oldSelector: string, testId: string, value?: string) {
  if (!react) {
    return page.locator(oldSelector).evaluate((el: HTMLSelectElement, wanted) => {
      el.value = wanted ?? [...el.options].find(o => o.value && o.value !== '__other')!.value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return el.value;
    }, value);
  }
  await page.getByTestId(testId).click();
  const options = page.locator('.ui-sel-pop [role="option"]:not([data-value=""])');
  const option = value ? page.locator(`.ui-sel-pop [role="option"][data-value="${value}"]`) : options.first();
  const chosen = (await option.getAttribute('data-value'))!;
  await option.click();
  return chosen;
}

test('邀請：每個專案各自的權限與職稱，清單、受邀頁、加入後權限一致', async ({ page, server }) => {
  const owner = (await ok(server, null, '/api/join', 'POST', { name: '邀請管理員', roomCode: 'room-code-1' }))
    .token;
  const device = (await ok(server, owner, '/api/auth/code', 'POST', { code: owner })).token;

  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'zh'));
  await tokenLogin(page, server, device, '/admin/invites');
  await page.locator('[data-pm-invite]').click();
  const form = page.locator('#inv-new');
  await form.locator('[name="projects"][value="預設專案"]').check();
  await choose(page, '[data-inv-access="預設專案"]', 'inv-access-預設專案', 'viewer');
  await form.locator('[name="projects"][value="第二專案"]').check();
  await choose(page, '[data-inv-access="第二專案"]', 'inv-access-第二專案', 'admin');
  const title = await choose(page, '#inv-new [data-inv-role="預設專案"]', 'inv-role-預設專案');
  expect(title).toBeTruthy();
  await form.locator('[name="name"]').fill('受邀成員');
  await form.evaluate((f: HTMLFormElement) => f.requestSubmit());
  const url = (await page.locator('#inv-url').textContent())!.trim();
  await page.keyboard.press('Escape');
  const row = page.locator('.pm-irow', { hasText: '受邀成員' });
  await expect(row).toContainText('唯讀');
  await expect(row).toContainText(title);

  await page.evaluate(() => localStorage.removeItem('aigile-switch-token'));
  await page.goto(url);
  const accept = page.locator('#inv-form');
  await expect(accept.locator('[name="name"]')).toHaveValue('受邀成員');
  await expect(page.locator('.inv-meta')).toContainText(`預設專案 · 唯讀 · ${title}`);
  await expect(page.locator('.inv-meta')).toContainText('第二專案 · 管理員');
  await accept.locator('[name="username"]').fill('invited-person');
  await accept.locator('[name="password"]').fill('fixture-invite-password');
  await accept.locator('[name="passwordAgain"]').fill('fixture-invite-password');
  await accept.evaluate((f: HTMLFormElement) => f.requestSubmit());
  await expect(page.locator('#app')).toBeVisible();

  const token = await page.evaluate(() => localStorage.getItem('aigile-switch-token'));
  const me = await ok(server, token, '/api/me');
  expect(me.name).toBe('受邀成員');
  expect(me.projects).toContain('預設專案');
  expect(me.readOnlyIn).toContain('預設專案');
  const roster = await ok(server, owner, '/api/roster');
  const memberships = roster.members.find(
    (p: { participantId: string }) => p.participantId === me.participantId,
  ).memberships;
  expect(memberships).toContainEqual(expect.objectContaining({ project: '第二專案', role: 'admin' }));

  // 有群組密碼時，自己註冊的表單有「房間碼」欄
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${server.url}/login`);
  await page.locator('#self-join').click();
  await expect(page.locator('#room-code-field')).toContainText('房間碼');
});
