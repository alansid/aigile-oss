// 以隔離伺服器登入真實畫面。新 API 的回應固定，能單獨驗證前端送出的權限、欄位及範本契約。
import assert from 'node:assert/strict';
import {startKit, findBrowser, until} from './browser-kit.js';

if (!findBrowser()) { console.log('project-access-ui-test：略過（找不到瀏覽器）'); process.exit(0); }
const kit = await startKit('project-access-ui');
try {
  const person = (await kit.call(null,'/api/join','POST',{name:'測試管理員',role:'PO'})).body;
  const id = person.participant.participantId;
  const card = (await kit.call(person.token,'/api/cards','POST',{project:'預設專案',requestId:'column-card',title:'移到下一欄',status:'進行中',ownerId:id})).body;
  assert.ok(card.cardId);
  const {js,login,cdp,goto} = await kit.browser(1280,900);
  function installFixture(myId) {
    const realFetch = window.fetch.bind(window), project = '/api/projects/預設專案';
    const json = body => new Response(JSON.stringify(body),{headers:{'Content-Type':'application/json'}});
    const statuses = ['待處理','進行中','已完成'].map((name,i) => ({id:'col'+i,name,category:name,position:i,color:'blue'}));
    statuses.push({id:'testing',name:'測試中',category:'進行中',position:3,color:'red'});
    const template = {id:'starter',name:'範本甲',visibility:'private',statuses:statuses.slice(0,3)};
    const person = {participantId:myId,name:'測試管理員',memberType:'human',role:'admin',title:'PO',memberships:[],workspaceRole:'admin',platformRole:'admin'};
    const calls = window.fixtureCalls = [];
    window.fetch = async (url,init = {}) => {
      const path = decodeURIComponent(new URL(url,location.origin).pathname), method = init.method || 'GET';
      const body = init.body ? JSON.parse(init.body) : undefined;
      if (path === '/api/health') {
        const r = await realFetch(url,init);
        return json({...await r.json(),directorySignIn:true});
      }
      if (path === '/api/me') {
        const r = await realFetch(url,init);
        return json({...await r.json(),loginProvider:'directory'});
      }
      if (path === '/api/auth/directory') {
        window.fixtureDirectoryAttempt = body.username;
        return new Response(JSON.stringify({error:{code:'FORBIDDEN',message:'Invitation required'}}),{status:403});
      }
      if (path === '/api/projects' && method === 'GET') window.fixtureWorkspaceHeader = new Headers(init.headers).get('X-Aigile-Workspace');
      if (path === '/api/workspaces') return json({items:[{id:'default',name:'預設',role:'member'},{id:'second',name:'工作區二',role:'member'}],currentWorkspaceId:sessionStorage.getItem('aigile-workspace') || 'default',canCreate:false});
      if (path === '/api/workspace/settings') return json({createProjects:'approval',canManage:sessionStorage.fixtureRequestOnly !== 'true'});
      if (path === '/api/project-creation-requests' && method === 'GET') return json({items:[],canReview:false});
      if (method !== 'GET') calls.push({path,method,body:path === '/api/auth/reauth' ? undefined : body});
      if (path === '/api/platform/directory-identity') {
        const loginName = new URL(url,location.origin).searchParams.get('login');
        return json({id:'12a34567-a1b2-4c3d-a321-ab1234567890',displayName:loginName});
      }
      if (path === '/api/participants/'+myId+'/directory-identity' && method === 'PUT') return json({ok:true});
      if (path === '/api/project-creation-requests' && method === 'POST') return json({id:'request-1',status:'pending'});
      if (path === '/api/workspace/delete-policy') {
        if (method === 'GET') return json({recoveryDays:30,deleteOwnMessages:'admins'});
        if (!window.testVerified) return new Response(JSON.stringify({error:{code:'REAUTH_REQUIRED',message:'Reauthentication required'}}),{status:403});
        return json({ok:true});
      }
      if (path === '/api/auth/reauth' && method === 'POST') {
        if (body.username !== 'fixture-user' || body.password !== 'fixture') return new Response('{}',{status:400});
        window.testVerified = true; return json({ok:true});
      }
      if (path === '/api/audit-log') return json({items:[{id:'1',action:'project.restore',targetId:'old',at:'2026-12-01T00:00:00Z'}],nextBefore:null});
      if (path === '/api/projects/deleted' && new URL(url,location.origin).searchParams.get('expired')==='1') {
        return json({items:window.noExpired ? [] : [{projectId:'expired',name:'保留的專案',purgeAt:'2026-11-30T00:00:00Z',canRestore:false}]});
      }
      if (path === '/api/projects/expired/purge-preview') return window.denyPreview
        ? new Response(JSON.stringify({error:{code:'NOT_FOUND',message:'Not found'}}),{status:404})
        : json({projectId:'expired',name:'保留的專案',retentionMode:'preview-only',counts:{cards:7},evidence:{approvals:2}});
      if (path === '/api/projects/deleted') return json({items:window.testRestored ? [] : [{projectId:'old',name:'已封存專案',purgeAt:'2026-12-31T00:00:00Z',canRestore:true}]});
      if (path === '/api/message-clears') return json({items:[]});
      if (path === '/api/projects/old/restore' && method === 'POST') {window.testRestored = true;return json({ok:true});}
      if (path === '/api/projects' && method === 'GET') {
        const r = await realFetch(url,init), data = await r.json();
        for (const item of data.items || []) {
          item.visibility = sessionStorage.fixtureVisibility || 'review';
          item.canManage = sessionStorage.fixtureViewer !== 'true';
        }
        return json(data);
      }
      if (path === project + '/statuses') return json({items:statuses,categories:['待處理','進行中','已完成'],colors:['blue','red'],required:['待處理','進行中','已完成'],limits:{name:20,min:3,max:12},canManage:true});
      if (path === project + '/statuses/order') {
        statuses.sort((a,b) => body.ids.indexOf(a.id)-body.ids.indexOf(b.id));
        return json({items:statuses});
      }
      if (path === project + '/members' && method === 'GET') return json({members:[person],canManage:sessionStorage.fixtureViewer !== 'true'});
      if (path.endsWith('/board-status')) {
        const r = await realFetch(url.replace(/\/board-status$/, ''),{headers:init.headers});
        return json({...await r.json(),statusId:body.statusId,statusName:'測試中'});
      }
      if (path === '/api/roster') return json({members:[person],can:{assignPlatformAdmin:true,assignWorkspaceAdmin:true}});
      if (path === project + '/visibility') { sessionStorage.fixtureVisibility = body.visibility; return json({visibility:body.visibility}); }
      if (path === '/api/workspace/project-templates') return json({items:[template],canManage:true});
      if (path.endsWith('/project-templates/starter')) return json(template);
      if (path === '/api/projects' && method === 'POST') return json({id:'copied'});
      return realFetch(url,init);
    };
  }
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+installFixture.toString()+')('+JSON.stringify(id)+')'});
  const click = async s => { await until(() => js('!!document.querySelector('+JSON.stringify(s)+')'),10000,s); await js('document.querySelector('+JSON.stringify(s)+').click();true'); };
  const change = (s,value) => js('(()=>{const e=document.querySelector('+JSON.stringify(s)+');e.value='+JSON.stringify(value)+';e.dispatchEvent(new Event("change",{bubbles:true}));return true})()');
  const last = (path,method) => js('window.fixtureCalls.findLast(x=>x.path==='+JSON.stringify(path)+'&&x.method==='+JSON.stringify(method)+')?.body');
  const close = () => click('#modal-root [data-close]');
  await login(person.token,'/p/main/settings/basics');
  await click('[data-project-access]');
  await until(() => js('!!document.querySelector("[data-visibility]")'),6000,'可見度');
  await change('[data-visibility]','private');
  await until(() => js('sessionStorage.fixtureVisibility === "private"'),5000,'私人專案');
  await close();
  await click('[data-project-columns]');
  await click('[data-sid="col0"] [data-move-down]');
  await click('[data-save-order]');
  assert.deepEqual(await last('/api/projects/預設專案/statuses/order','PUT'),{ids:['col1','col0','col2','testing']});
  await close();
  await click('[data-open="members"]');
  await click('[data-open-roster]');
  await until(() => js('document.querySelector("[data-rank=workspaceRole]")?.value==="admin"'),5000,'名冊顯示工作區角色');
  await click('[data-directory-link]');
  await js('const lookup=document.querySelector("#modal-root form");lookup.elements.login.value="fixture-user";lookup.requestSubmit();true');
  await until(() => js('document.querySelector("[data-found]")?.textContent.includes("fixture-user")'),5000,'先確認查回的公司身分');
  await click('[data-found] button');
  const directoryLink = '/api/participants/'+id+'/directory-identity';
  assert.deepEqual(await until(() => last(directoryLink,'PUT'),5000,'公司身分綁到所選成員'),{directoryId:'12a34567-a1b2-4c3d-a321-ab1234567890'});
  await until(() => js('!!document.querySelector("[data-rank=workspaceRole]")'),5000,'綁定成功回名冊');
  await close();
  await goto('/p/main/work');
  await click('[data-view="B"]');
  await until(() => js('!!document.querySelector(".bcol[data-status-id=testing]")'),5000,'看板載入自訂欄位');
  await js('(()=>{const dataTransfer=new DataTransfer();dataTransfer.setData("text/plain",'+JSON.stringify(card.cardId)+');document.querySelector(".bcol[data-status-id=testing]").dispatchEvent(new DragEvent("drop",{dataTransfer,bubbles:true}));return true})()');
  await until(() => last('/api/cards/'+card.cardId+'/board-status','PUT'),5000,'同類別移欄');
  await until(() => js('!!document.querySelector('+JSON.stringify('.bcol[data-status-id=testing] .ctile[data-card="'+card.cardId+'"]')+')'),5000,'卡片只出現在新欄');
  await js('sessionStorage.fixtureViewer="true";localStorage.setItem("aigile-lang","en");true');
  await goto('/p/main/settings/basics');
  await click('[data-project-access]');
  await until(() => js('document.querySelector("[data-visibility]")?.disabled'),5000,'唯讀可見度');
  assert.equal(await js('document.querySelector("[data-visibility] option[value=private]").textContent'),'Private');
  assert.equal(await js('!!document.querySelector("[data-remove-member]")'),false);
  await close();
  await goto('/hub');
  await click('[data-hub-newproj]');
  await until(() => js('document.querySelector("[data-template]")?.options.length === 2'),8000,'範本選單');
  await change('[data-template]','starter');
  await until(() => js('document.querySelector("[data-template-visibility]")?.value==="private"'),5000,'套用範本');
  await js('document.querySelector("#np-form [name=name]").value="新專案"; document.querySelector("#np-form [name=name]").dispatchEvent(new Event("input",{bubbles:true}));true');
  await click('[form=np-form][type=submit]');
  const created = await until(() => last('/api/projects','POST'),8000,'建立專案時帶入範本值');
  assert.equal(created.visibility,'private');
  assert.deepEqual(created.statuses.map(s => s.name),['待處理','進行中','已完成']);
  assert.ok(created.statuses.every(s => !('id' in s)));
  await goto('/admin/audit');
  await click('[data-recovery-policy]');
  await click('#modal-root form button');
  await until(() => js('!!document.querySelector("#device-reauth")'),5000,'需要此裝置重新驗證');
  await click('.confirm-root button[data-close]');
  assert.equal(await js('fixtureCalls.filter(x=>x.path==="/api/workspace/delete-policy"&&x.method==="PUT").length'),1);
  await click('#modal-root form button');
  await until(() => js('!!document.querySelector("#device-reauth")'),5000,'重新驗證');
  await js('const reauth=document.querySelector("#device-reauth");reauth.elements.username.value="fixture-user";reauth.querySelector("[type=password]").value="fixture";reauth.requestSubmit();true');
  await until(() => js('fixtureCalls.filter(x=>x.path==="/api/workspace/delete-policy"&&x.method==="PUT").length===3'),5000,'通過後只重試一次');
  await close();
  await click('[data-management-audit]');
  await until(() => js('document.querySelector("[data-audit-list]")?.textContent.includes("project.restore")'),5000,'稽核紀錄');
  await close();
  await click('[data-recovery-center]');
  await click('[data-restore-row]');
  await until(() => js('window.testRestored===true && !document.querySelector("[data-restore-row]")'),5000,'復原後清單更新');
  await click('[data-expired-projects]');
  await click('[data-preview-project]');
  await until(() => js('document.querySelector("[data-expired-preview]").textContent.includes("Approval records2")'),5000,'唯讀預覽列出證據數量');
  assert.ok(await js('document.querySelector("[data-expired-preview]").textContent.includes("Cards7")'));
  assert.equal(await js('!!document.querySelector("[data-expired-preview] button, [data-restore-row]")'),false);
  await js('window.denyPreview=true;true');
  await click('[data-preview-project]');
  await until(() => js('!!document.querySelector("#modal-root [role=alert]").textContent && !document.querySelector("[data-expired-preview]").textContent'),5000,'無權查看時清掉舊預覽');
  await js('window.noExpired=true;true');
  await click('[data-back]');
  await click('[data-expired-projects]');
  await until(() => js('document.querySelector("[data-expired-list]").textContent.includes("No projects are past their recovery period")'),5000,'到期清單為空');
  await close();
  await js('sessionStorage.fixtureRequestOnly="true";true');
  await click('[data-av="workspaces"]');
  await click('[data-workspace-project]');
  await until(() => js('!!document.querySelector("#np-form [name=reason]")'),5000,'申請表');
  await js('(()=>{const f=document.querySelector("#np-form"); f.elements.name.value="需審核";f.elements.reason.value="測試";f.elements.name.dispatchEvent(new Event("input",{bubbles:true}));f.requestSubmit();return true})()');
  const request = await until(() => last('/api/project-creation-requests','POST'),7000,'送出建案申請');
  assert.equal(request.reason,'測試'); assert.ok(request.requestId);
  await close();
  await click('[data-av="workspaces"]');
  await click('[data-switch-workspace="second"]');
  await until(() => js('location.pathname==="/hub" && window.fixtureWorkspaceHeader==="second"'),10000,'切換後第一批請求帶工作區');
  await js('localStorage.removeItem("aigile-switch-token");sessionStorage.removeItem("aigile-workspace");true');
  await goto('/');
  await until(() => js('document.querySelector("#login-main")?.hidden===false&&!document.querySelector("#directory-signin").hidden'),10000,'啟用公司登入');
  await js('(()=>{const f=document.querySelector("#directory-form");f.closest("details").open=true;f.elements.username.value="fixture-user";f.elements.password.value="fixture";f.requestSubmit();return true})()');
  await until(() => js('window.fixtureDirectoryAttempt==="fixture-user" && !!document.querySelector("#directory-form [role=alert]").textContent'),5000,'登入結果留在登入頁');
  assert.equal(await js('document.querySelector("#directory-form [name=password]").value'),'');
  console.log('project-access-ui-test：權限、看板、範本、再驗證、稽核、復原、建案、工作區與公司登入通過');
} finally { await kit.stop(); }
