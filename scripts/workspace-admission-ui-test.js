import assert from 'node:assert/strict';
import { findBrowser, startKit, until } from './browser-kit.js';

if (!findBrowser()) { console.log('workspace-admission-ui-test: skipped (no browser)'); process.exit(0); }
const kit = await startKit('workspace-admission-ui');
try {
  const join = async (name, username) => {
    const r = await kit.call(null,'/api/join','POST',{name, username, password:'fixture-user-password', passwordAgain:'fixture-user-password'});
    assert.equal(r.status,201,JSON.stringify(r.body.error)); return r.body;
  };
  const admin = await kit.deviceJoin('Owner','site-owner'), manager = await kit.deviceJoin('Manager','local-manager');
  const existing = await join('Existing','existing-user');
  const id = p => p.participant.participantId;
  async function request(actor, workspace, path, method='GET', body) {
    const r = await fetch(kit.BASE+path,{method,headers:{Authorization:'Bearer '+actor.token,'X-Aigile-Workspace':workspace,'Content-Type':'application/json'},body:body && JSON.stringify(body)});
    assert.ok(r.ok,path+' '+r.status); return r.json();
  }
  await request(admin,'default','/api/participants/'+id(manager)+'/workspace-role','PUT',{role:'admin'});
  const beta = (await request(admin,'default','/api/workspaces','POST',{name:'Beta'})).id;
  const project = (await request(admin,beta,'/api/projects','POST',{name:'BetaReview',slug:'beta-review'})).id;
  const {js,login,goto,cdp} = await kit.browser(1280,900);
  const query = s=>'document.querySelector('+JSON.stringify(s)+')';
  const wait = (expr,label)=>until(()=>js(expr),18000,label);
  async function click(s) { await wait(query(s)+' && !'+query(s)+'.disabled',s); await js(query(s)+'.click();true'); }
  const set = (s,v)=>js(query(s)+'.value='+JSON.stringify(v)+';true');
  const switchTo = async zone=>{
    await click('[data-av=workspaces]'); await click('[data-switch-workspace="'+zone+'"]');
    await wait('sessionStorage.getItem("aigile-workspace")==='+JSON.stringify(zone)+' && !document.querySelector("#app").hidden && !document.querySelector("[data-switch-workspace]")','workspace switched');
  };
  async function saveRetention(host,value) {
    const s=host+' [data-retention-hours]'; await wait('!!'+query(s),'retention control');
    await set(s,value);
    await js(query(host+' [role=status]')+'.textContent="";true'); // 清掉上一次的「已儲存」，不然沒等到這次存完
    await click(host+' [data-save-retention]');
    await wait(query(host+' [role=status]')+'?.textContent.match(/Saved|已儲存/)','retention saved');
  }
  await login(admin.token,'/admin/platform');
  await wait('!!'+query('[data-platform-retention] [data-retention-hours]'),'platform settings');
  assert.ok(await js('!!document.querySelector("[data-bk=export]") && document.querySelector("#page-work").textContent.includes("匯入備份") && document.querySelector("#page-work").textContent.includes("示範資料")'));
  await saveRetention('[data-platform-retention]','6');
  await goto('/hub'); await click('[data-av=workspaces]');
  await saveRetention('[data-workspace-retention]','72');
  assert.equal((await request(admin,'default','/api/platform/settings')).fileTtl.hours,6);
  await saveRetention('[data-workspace-retention]','');
  assert.equal((await request(admin,'default','/api/file-ttl')).hours,6);
  await click('#modal-root [data-close]'); await switchTo(beta);
  async function invite(name,role) {
    await click('[data-av=workspaces]'); await click('[data-workspace-invite]');
    await click('#inv-new [name=projects][value="'+project+'"]');
    await set('[data-inv-access="'+project+'"]',role);
    await set('#inv-new [name=name]',name);
    await js('document.querySelector("#inv-new").requestSubmit();true');
    return wait(query('#inv-url')+'?.textContent','generated workspace invite');
  }
  const oldLink = await invite('Joined','admin'); await click('#modal-root [data-close]');
  const newLink = await invite('NewBeta','member');
  await js('localStorage.setItem("aigile-lang","en");localStorage.removeItem("aigile-switch-token");sessionStorage.clear();true');
  await cdp('Emulation.setDeviceMetricsOverride',{width:375,height:800,deviceScaleFactor:1,mobile:false});
  await goto(oldLink);
  await wait(query('.inv-group')+'?.textContent==="Beta"','correct invitation workspace');
  await wait(query('.inv-meta')+'?.textContent.includes("Admin")','invited project admin role');
  assert.ok(await js('document.documentElement.scrollWidth <= innerWidth + 1'),'invite fits 375px');
  await js('const mode=document.querySelector("[data-invite-mode]");mode.value="existing";mode.dispatchEvent(new Event("change"));true');
  await set('#inv-form [name=name]','Owner'); await set('[name=accountName]','existing-user'); await set('[name=accountPassword]','fixture-user-password');
  await js('document.querySelector("#inv-form").requestSubmit();true');
  await wait(query('#inv-form [name=name]')+'?.value.startsWith("Owner-")','server name suggestion');
  await js('document.querySelector("#inv-form").requestSubmit();true');
  await wait('sessionStorage.getItem("aigile-workspace")==='+JSON.stringify(beta)+' && !document.querySelector("#app").hidden','existing account joined Beta');
  assert.ok((await request(existing,beta,'/api/roster')).members.find(m=>m.participantId===id(existing)).memberships.some(p=>p.project===project && p.role==='admin'));
  await cdp('Emulation.clearDeviceMetricsOverride');
  await switchTo('default'); await switchTo(beta);
  await js('localStorage.removeItem("aigile-switch-token");sessionStorage.clear();true'); await goto(newLink);
  await wait('!!'+query('#inv-form [name=username]'),'new account fields');
  await set('#iv-user','new-beta'); await set('#iv-pwd','new-beta-password'); await set('#iv-again','new-beta-password');
  await js('document.querySelector("#inv-form").requestSubmit();true');
  await wait('sessionStorage.getItem("aigile-workspace")==='+JSON.stringify(beta)+' && !document.querySelector("#app").hidden','new user joined Beta');
  const guestToken = await js('localStorage.getItem("aigile-switch-token")');
  assert.ok((await request({token:guestToken},beta,'/api/me')).projects.includes(project));
  await js('sessionStorage.clear();true'); await login(manager.token,'/admin/platform');
  await wait('!!document.querySelector(".adm-sec-todo")','workspace admin returned to pending tasks');
  assert.equal(await js('!!document.querySelector("[data-adm=platform],[data-platform-retention]")'),false);
  await goto('/hub'); await click('[data-av=workspaces]'); await click('[data-workspace-roster]');
  const row='[data-person="'+id(existing)+'"]';
  await wait('!!'+query(row+' [data-workspace-remove]'),'workspace removal allowed');
  assert.equal(await js(query(row)+'.textContent.includes("停用")'),false);
  await click(row+' [data-workspace-remove]'); await click('.confirm-root [data-ok]');
  await wait('!'+query(row),'removed from selected workspace');
  assert.equal((await request(existing,beta,'/api/me')).participantId,id(existing));
  console.log('workspace-admission-ui-test: platform defaults, workspace override, scoped removal, existing/new invite admissions passed');
} finally { await kit.stop(); }
