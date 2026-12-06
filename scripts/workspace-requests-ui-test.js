import assert from 'node:assert/strict';
import { findBrowser, startKit, until } from './browser-kit.js';

if (!findBrowser()) {
  console.log('workspace-requests-ui-test：略過（找不到瀏覽器）');
  process.exit(0);
}

const kit = await startKit('workspace-requests');
try {
  const join = async name => (await kit.call(null, '/api/join', 'POST', { name })).body;
  // 主管用瀏覽器裝置、先不驗證：第一次建工作區要從畫面的驗證框通過
  const admin = await kit.deviceJoin('工作區主管', 'requests-owner', {}, { verify: false }), member = await join('建案申請人');
  const { js, login } = await kit.browser(1280, 900);
  const select = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
  async function click(selector) {
    await until(() => js('!!' + select(selector)), 10000, selector);
    await js(select(selector) + '.click(); true');
  }
  const openSettings = () => click('[data-av="workspaces"]');
  const close = () => click('#modal-root [data-close]');
  async function waitFor(predicate, label) {
    await until(() => js(predicate), 12000, label);
  }
  async function setPolicy(value) {
    const policy = select('[data-create-policy]');
    await waitFor(policy + ' && !' + policy + '.disabled', '管理員政策表單');
    await js(policy + '.value=' + JSON.stringify(value) + '; ' + policy + '.dispatchEvent(new Event("change",{bubbles:true})); true');
    await waitFor(policy + '?.value===' + JSON.stringify(value) + ' && !' + policy + '.disabled', '政策已儲存');
  }
  async function submitRequest(name) {
    await click('[data-workspace-project]');
    await waitFor("!!document.querySelector('#np-form [name=reason]')", '建案申請表');
    await js('(() => { const f=document.querySelector("#np-form"); f.elements.name.value=' + JSON.stringify(name) +
      '; f.elements.name.dispatchEvent(new Event("input",{bubbles:true})); f.elements.reason.value="設立工作小組"; f.requestSubmit(); return true; })()');
    await waitFor('Array.from(document.querySelectorAll("[data-request-row] b")).some(e=>e.textContent===' + JSON.stringify(name) + ')', '新增申請列');
  }
  async function details(name) {
    await js('Array.from(document.querySelectorAll("[data-request-row]")).find(e=>e.querySelector("b").textContent===' +
      JSON.stringify(name) + ').querySelector("[data-request-details]").click(); true');
  }
  await login(admin.token);
  await openSettings();
  await setPolicy('members');
  await close(); await openSettings();
  await waitFor('document.querySelector("[data-create-policy]")?.value==="members"', '主區重新開啟後保留政策');
  await setPolicy('admins');
  await waitFor('!!document.querySelector("[data-new-workspace] input")', '建立工作區表單');
  await js('const f=document.querySelector("[data-new-workspace]"); f.elements.name.value="第二工作區"; f.requestSubmit(); true');
  await waitFor("!!document.querySelector('#device-reauth input[type=password]')", '建工作區要再驗證');
  await js('(() => { const f=document.querySelector("#device-reauth"); f.querySelector("[type=password]").value="fixture-user-password"; f.requestSubmit(); return true; })()');
  const workspace = await until(async () => (await kit.call(admin.token, '/api/workspaces')).body.items
    .find(item => item.name === '第二工作區')?.id, 10000, '新區出現在清單');
  await click('[data-switch-workspace="' + workspace + '"]');
  await waitFor("sessionStorage.getItem('aigile-workspace')===" + JSON.stringify(workspace) +
    " && document.querySelector('#app')?.hidden===false && !!document.querySelector('[data-av=workspaces]')", '次工作區載入');
  await openSettings();
  const memberField = '[data-workspace-member] input';
  await waitFor('!!' + select(memberField), '次工作區新增成員');
  await js(select(memberField) + '.value=' + JSON.stringify(member.participant.participantId) + '; ' +
    select(memberField) + '.form.requestSubmit(); true');
  await waitFor("document.body.textContent.includes('已加入工作區')", '已加入成員');
  await setPolicy('approval');
  assert.equal((await kit.call(admin.token, '/api/workspace/settings')).body.createProjects, 'admins', '主區政策獨立');

  await login(member.token);
  await openSettings();
  await waitFor('!!document.querySelector("[data-create-policy]")', '一般成員工作區設定');
  assert.equal(await js('document.querySelector("[data-create-policy]").disabled'), true);
  assert.equal(await js('!!document.querySelector("[data-workspace-member], [data-new-workspace]")'), false);
  await submitRequest('審核中專案');
  await click('[data-request-details]');
  await waitFor("!!document.querySelector('button[value=withdraw]')", '申請人可撤回');
  assert.equal(await js("!!document.querySelector('button[value=approve]')"), false);
  await close();

  await login(admin.token);
  await openSettings();
  await click('[data-project-requests]');
  const external = await fetch(kit.BASE + '/api/project-creation-requests', {method:'POST',headers:{Authorization:'Bearer ' + member.token,'X-Aigile-Workspace':workspace,'Content-Type':'application/json'},
    body:JSON.stringify({name:'另一視窗的申請',reason:'同步驗收',requestId:'live-create'})}).then(r=>r.json());
  assert.ok(external.id);
  await until(() => js('document.querySelector("#modal-root")?.textContent.includes("另一視窗的申請")'), 30000, '開啟中的審核清單自動更新');
  await details('審核中專案');
  await click('button[value=approve]');
  await waitFor("Array.from(document.querySelectorAll('[data-request-row]')).some(r=>r.textContent.includes('審核中專案') && r.textContent.includes('已核准'))", '管理員核准建案');
  await login(member.token);
  const visible = await js("fetch('/api/projects',{headers:{Authorization:'Bearer '+localStorage.getItem('aigile-switch-token'),'X-Aigile-Workspace':sessionStorage.getItem('aigile-workspace')}}).then(r=>r.json()).then(r=>r.items.some(p=>p.name==='審核中專案'))");
  assert.equal(visible, true);
  assert.ok(!(await kit.call(member.token, '/api/projects')).body.items.some(p => p.name === '審核中專案'));
  await openSettings();
  await submitRequest('待撤回');
  await details('待撤回'); await click('button[value=withdraw]');
  await waitFor('document.querySelector("[data-request-row]")?.textContent.includes("已撤回")', '提交人撤回');
  await close(); await openSettings();
  await submitRequest('待駁回');
  await login(admin.token); await openSettings(); await click('[data-project-requests]');
  await waitFor('!!document.querySelector("[data-request-row]")', '管理員查看收件');
  // 保留第一筆明細的真實回應，等第二筆已顯示再送回，固定網路先後順序。
  await js(`(() => {
    const fetchOriginal = window.fetch.bind(window);
    let delayNext = true;
    window.reviewWrites = 0;
    window.fetch = async (url, options) => {
      const path = new URL(url, location.origin).pathname;
      if (path.endsWith('/reject') && options?.method === 'POST') window.reviewWrites++;
      const response = await fetchOriginal(url, options);
      if (delayNext && /^\\/api\\/project-creation-requests\\/[^/]+$/.test(path)) {
        delayNext = false;
        await new Promise(resolve => { window.finishOldDetail = resolve; });
      }
      return response;
    };
    return true;
  })()`);
  await details('待撤回');
  await waitFor('typeof window.finishOldDetail === "function"', '第一筆明細暫緩');
  await details('待駁回');
  await waitFor('!!document.querySelector("button[value=reject]")', '可駁回');
  await js('window.finishOldDetail(); new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  assert.equal(await js('document.querySelector("#modal-root h3").textContent'), '待駁回');
  await js('document.querySelector("#modal-root textarea").value="尚缺說明"; true');
  await js('const rejectButton=document.querySelector("button[value=reject]"); rejectButton.click(); rejectButton.click(); true');
  await waitFor('document.querySelector("[data-request-row]")?.textContent.includes("已拒絕")', '審核駁回');
  assert.equal(await js('window.reviewWrites'), 1);
  await close(); await openSettings(); await setPolicy('members');
  await login(member.token); await openSettings(); await click('[data-workspace-project]');
  await waitFor('!!document.querySelector("#np-form")', '成員可直接建案');
  assert.equal(await js('!!document.querySelector("#np-form [name=reason]")'), false);
  await login(admin.token); await openSettings(); await setPolicy('admins');
  await login(member.token); await openSettings();
  await waitFor('document.querySelector("[data-create-policy]")?.value==="admins"', '成員檢視僅管理員政策');
  assert.equal(await js('!!document.querySelector("[data-workspace-project]")'), false);
  console.log('workspace-requests-ui-test：次工作區載入、成員准入、申請、核准及專案隔離均通過');
} finally {
  await kit.stop();
}
