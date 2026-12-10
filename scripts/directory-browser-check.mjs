import assert from 'node:assert/strict';
import { findBrowser, startKit, until } from './browser-kit.js';

// 公司帳號的 React 畫面流程，接真的伺服器與本機 LDAPS 替身。
export async function checkDirectoryBrowser(env, credentials, identity) {
  const executablePath = findBrowser();
  if (!executablePath) {
    console.log('公司登入畫面測試略過（找不到瀏覽器）');
    return;
  }
  const { chromium, expect } = await import('@playwright/test');
  const kit = await startKit('directory-browser', { env: { ...env, AD_ALLOW_INSECURE_HTTP: 'true' } });
  let browser;
  try {
    const adminLogin = { username: 'directory-admin', password: 'admin-fixture-password' };
    await kit.call(null, '/api/join', 'POST', { name: '名冊管理員', ...adminLogin, passwordAgain: adminLogin.password });
    const owner = (await kit.call(null, '/api/auth/password', 'POST', adminLogin)).body;
    const local = { username: 'local-directory-test', password: 'local-fixture-password' };
    const member = (await kit.call(null, '/api/join', 'POST', {
      name: '公司成員', ...local, passwordAgain: local.password,
    })).body;
    assert.ok(member.participant, '已建立待連結成員');
    const memberId = member.participant.participantId;

    browser = await chromium.launch({ executablePath });
    const page = await (await browser.newContext({ locale: 'zh-TW', viewport: { width: 1280, height: 900 } })).newPage();
    page.setDefaultTimeout(15000);
    const storedToken = () => page.evaluate(() => localStorage.getItem('aigile-switch-token'));
    const workspace = () => page.evaluate(() => sessionStorage.getItem('aigile-workspace'));
    async function freshLoginPage() {
      await page.goto(kit.BASE + '/login');
      await page.evaluate(() => { localStorage.removeItem('aigile-switch-token'); sessionStorage.clear(); });
      await page.goto(kit.BASE + '/');
      await expect(page.locator('#directory-signin')).toBeVisible();
    }
    async function companySignIn() {
      await page.locator('#directory-signin summary').click();
      const form = page.locator('#directory-form');
      await form.locator('[name=username]').fill(credentials.login);
      await form.locator('[name=password]').fill(credentials.password);
      await form.locator('button[type=submit]').click();
    }
    async function signedInMember() {
      await expect(page.getByTestId('app')).toBeVisible();
      const me = (await kit.call(await storedToken(), '/api/me')).body;
      assert.equal(me.participantId, memberId);
      return me.loginProvider;
    }
    async function ownerAt(path) {
      await page.goto(kit.BASE + '/login');
      await page.evaluate(token => { sessionStorage.clear(); localStorage.setItem('aigile-switch-token', token); }, owner.token);
      await page.goto(kit.BASE + path);
    }

    // 還沒獲准的公司帳號：留在登入頁、寫明要准入、密碼清掉
    await freshLoginPage();
    await companySignIn();
    await expect(page.locator('#directory-form [role=alert]')).toContainText('准入');
    await expect(page.locator('#directory-form [name=password]')).toHaveValue('');

    // 管理員在名冊把公司身分綁到成員（查詢前要重新驗證）
    await ownerAt('/admin/roster');
    await page.locator(`[data-ws-roster-person="${memberId}"]`).getByRole('button', { name: '連結公司身分' }).click();
    const dialog = page.getByRole('dialog').last();
    await dialog.locator('form input').fill(credentials.login);
    await dialog.locator('form button[type=submit]').click();
    const challenge = page.locator('#device-reauth');
    await challenge.locator('[type=password]').fill(adminLogin.password);
    await page.locator('button[form=device-reauth]').click();
    await expect(page.getByText(identity.displayName).last()).toBeVisible();
    await page.getByRole('button', { name: '確認連結' }).click();
    await expect(page.getByRole('button', { name: '確認連結' })).toHaveCount(0);

    // 綁好後公司帳號與本機帳號都登得進同一個人
    await freshLoginPage();
    await companySignIn();
    assert.equal(await signedInMember(), 'directory');
    await freshLoginPage();
    await page.getByTestId('login-username').fill(local.username);
    await page.getByTestId('login-password').fill(local.password);
    await page.getByTestId('login-password-submit').click();
    assert.equal(await signedInMember(), 'local');

    // 另一個工作區用公司帳號邀請：查不到的收件人有提示；受邀人用公司帳密加入
    const beta = (await kit.call(owner.token, '/api/workspaces', 'POST', { name: 'DirectoryBeta' })).body.id;
    await ownerAt('/hub');
    await page.evaluate(id => sessionStorage.setItem('aigile-workspace', id), beta);
    await page.goto(kit.BASE + '/admin/invites');
    await page.locator('[data-pm-invite]').first().click();
    const invite = page.locator('#inv-new');
    await invite.locator('[name=name]').fill('目錄受邀人');
    await invite.locator('[name=directoryLogin]').fill('missing-fixture-identity');
    await invite.locator('button[type=submit]').click();
    await expect(page.locator('#inv-new-err')).not.toBeEmpty();
    await invite.locator('[name=directoryLogin]').fill(credentials.login);
    await invite.locator('button[type=submit]').click();
    const link = (await page.locator('#inv-url').textContent()).trim();
    await freshLoginPage();
    await page.goto(link);
    const join = page.locator('#inv-form');
    await expect(page.getByTestId('invite-mode')).toHaveValue('company');
    await join.locator('[name=accountName]').fill(credentials.login);
    await join.locator('[name=accountPassword]').fill(credentials.password);
    await page.getByTestId('invite-submit').click();
    await expect(page.getByTestId('app')).toBeVisible();
    assert.equal(await workspace(), beta, '加入受邀的工作區');
    const accepted = await fetch(kit.BASE + '/api/me', {
      headers: { Authorization: `Bearer ${await storedToken()}`, 'X-Aigile-Workspace': beta },
    }).then(r => r.json());
    assert.equal(accepted.participantId, memberId);
    assert.equal(accepted.loginProvider, 'directory');

    // 同一台裝置已用公司帳號登入：第二個邀請可直接沿用
    const gamma = (await kit.call(owner.token, '/api/workspaces', 'POST', { name: 'DirectoryGamma' })).body.id;
    const invitation = await fetch(kit.BASE + '/api/invites', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + owner.token, 'X-Aigile-Workspace': gamma, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '同一公司成員', directoryLogin: credentials.login, projects: [] }),
    }).then(r => r.json());
    assert.ok(invitation.url);
    await page.goto(invitation.url);
    await page.getByTestId('invite-mode').selectOption('session');
    await page.getByTestId('invite-submit').click();
    await until(async () => (await workspace()) === gamma, 15000, '用現有公司登入加入第二個工作區');
    await expect(page.getByTestId('app')).toBeVisible();
    console.log('公司登入畫面通過：准入提示、公司及本機登入、目錄邀請使用帳密或既有目錄裝置加入');
  } finally {
    await browser?.close();
    await kit.stop();
  }
}
