import assert from 'node:assert/strict';
import { findBrowser, startKit, until } from './browser-kit.js';

export async function checkDirectoryBrowser(env, credentials, identity) {
  if (!findBrowser()) {
    console.log('公司登入畫面測試略過（找不到瀏覽器）');
    return;
  }
  const kit = await startKit('directory-browser', { env: { ...env, AD_ALLOW_INSECURE_HTTP: 'true' } });
  try {
    const adminLogin = { username: 'directory-admin', password: 'admin-fixture-password' };
    await kit.call(null, '/api/join', 'POST', { name: '名冊管理員', ...adminLogin, passwordAgain: adminLogin.password });
    const owner = (await kit.call(null, '/api/auth/password', 'POST', adminLogin)).body;
    const local = { username: 'local-directory-test', password: 'local-fixture-password' };
    const member = (await kit.call(null, '/api/join', 'POST', {
      name: '公司成員', ...local, passwordAgain: local.password,
    })).body;
    assert.ok(member.participant, '已建立待連結成員');
    const { login, js, goto } = await kit.browser();
    const query = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
    const wait = (expr, label) => until(() => js(expr), 15000, label);
    async function click(selector) {
      const el = query(selector);
      await wait(el + ' && !' + el + '.disabled', selector);
      await js(el + '.click(); true');
    }
    async function signIn(formId, username, password) {
      const f = query(formId);
      await wait(f + '?.elements.username', '登入表單');
      await js(f + '.elements.username.value=' + JSON.stringify(username) + '; ' +
        f + '.elements.password.value=' + JSON.stringify(password) + '; ' + f + '.requestSubmit(); true');
    }
    async function freshLoginPage() {
      await js('localStorage.removeItem("aigile-switch-token"); true');
      await goto('/');
      await wait('document.querySelector("#login-main")?.hidden === false && !document.querySelector("#directory-signin").hidden', '可選公司或本機帳號');
    }
    await login(owner.token, '/p/main/settings/basics');
    await freshLoginPage();
    await click('#directory-signin summary');
    await signIn('#directory-form', credentials.login, credentials.password);
    await wait(query('#directory-form [role=alert]') + '.textContent.includes("准入")', '公司帳號要先獲准');
    assert.equal(await js(query('#directory-form') + '.elements.password.value'), '');

    await login(owner.token, '/p/main/settings/basics');
    await click('[data-open="members"]'); await click('[data-open-roster]');
    await click('[data-person="' + member.participant.participantId + '"] [data-directory-link]');
    const lookup = query('#modal-root form');
    await js(lookup + '.elements.login.value=' + JSON.stringify(credentials.login) + '; ' + lookup + '.requestSubmit(); true');
    const challenge = query('#device-reauth');
    await wait('!!' + challenge, '查詢前在同一裝置重新驗證');
    await js(challenge + '.querySelector("[type=password]").value=' + JSON.stringify(adminLogin.password) + '; ' +
      challenge + '.requestSubmit(); true');
    await wait(query('[data-found]') + '?.textContent.includes(' + JSON.stringify(identity.displayName) + ')', '顯示查回的身分');
    await click('[data-found] button');
    await wait('!!document.querySelector("[data-open-roster], [data-rank=workspaceRole]") && !document.querySelector("[data-found]")', '已確認連結');

    await freshLoginPage(); await click('#directory-signin summary');
    await signIn('#directory-form', credentials.login, credentials.password);
    const checkMember = async () => {
      const token = await wait('localStorage.getItem("aigile-switch-token")', '取得裝置登入狀態');
      const me = (await kit.call(token, '/api/me')).body;
      assert.equal(me.participantId, member.participant.participantId);
      return me.loginProvider;
    };
    assert.equal(await checkMember(), 'directory');
    await freshLoginPage();
    await signIn('#pwd-form', local.username, local.password);
    assert.equal(await checkMember(), 'local');
    const beta = (await kit.call(owner.token,'/api/workspaces','POST',{name:'DirectoryBeta'})).body.id;
    await login(owner.token,'/hub'); await click('[data-av=workspaces]');
    await click('[data-switch-workspace="'+beta+'"]');
    await wait('sessionStorage.getItem("aigile-workspace")==='+JSON.stringify(beta)+' && !document.querySelector("#app").hidden && !document.querySelector("[data-switch-workspace]")','切換到目錄邀請的工作區');
    await click('[data-av=workspaces]'); await click('[data-workspace-invite]');
    await wait('document.querySelector("[data-directory-recipient]")?.hidden === false','公司收件人欄位');
    const createInvite = loginName=>js('const f=document.querySelector("#inv-new");f.elements.name.value="目錄受邀人";f.elements.directoryLogin.value='+JSON.stringify(loginName)+';f.requestSubmit();true');
    await createInvite('missing-fixture-identity');
    await wait('document.querySelector("#inv-new-err")?.textContent.length > 0','不存在收件人有提示');
    await js('document.querySelector("#inv-new").elements.directoryLogin.value='+JSON.stringify(credentials.login)+';document.querySelector("#inv-new").requestSubmit();true');
    const link = await wait('document.querySelector("#inv-url")?.textContent','目錄邀請連結');
    await freshLoginPage();
    await goto(link);
    await wait('document.querySelector("[data-invite-mode]")?.value==="company"','公司帳號接受邀請');
    await js('const f=document.querySelector("#inv-form");f.elements.accountName.value='+JSON.stringify(credentials.login)+';f.elements.accountPassword.value='+JSON.stringify(credentials.password)+';f.requestSubmit();true');
    await wait('sessionStorage.getItem("aigile-workspace")==='+JSON.stringify(beta)+' && !document.querySelector("#app").hidden','已加入受邀工作區');
    const token = await js('localStorage.getItem("aigile-switch-token")');
    const response = await fetch(kit.BASE+'/api/me',{headers:{Authorization:'Bearer '+token,'X-Aigile-Workspace':beta}});
    const accepted = await response.json();
    assert.equal(accepted.participantId,member.participant.participantId); assert.equal(accepted.loginProvider,'directory');
    const gamma = (await kit.call(owner.token,'/api/workspaces','POST',{name:'DirectoryGamma'})).body.id;
    const invitation = await fetch(kit.BASE+'/api/invites',{method:'POST',headers:{Authorization:'Bearer '+owner.token,'X-Aigile-Workspace':gamma,'Content-Type':'application/json'},
      body:JSON.stringify({name:'同一公司成員',directoryLogin:credentials.login,projects:[]})}).then(r=>r.json());
    assert.ok(invitation.url);
    await goto(invitation.url);
    await wait('document.querySelector("[data-invite-mode] option[value=session]")','確認已驗證的目錄裝置可用');
    await js('const select=document.querySelector("[data-invite-mode]");select.value="session";select.dispatchEvent(new Event("change"));document.querySelector("#inv-form").requestSubmit();true');
    await wait('sessionStorage.getItem("aigile-workspace")==='+JSON.stringify(gamma)+' && !document.querySelector("#app").hidden','用現有目錄裝置加入正確工作區');
    console.log('公司登入畫面通過：准入提示、公司及本機登入、目錄邀請使用帳密或既有目錄裝置加入');
  } finally {
    await kit.stop();
  }
}
