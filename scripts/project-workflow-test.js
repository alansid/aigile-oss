import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { startKit, until } from './browser-kit.js';
import { selectWorkflow } from '../src/workflow.js';
const kit = await startKit('workflow');
try {
  const pj = '預設專案';
  const url = '/api/projects/' + encodeURIComponent(pj) + '/workflow';
  const join = async (name,role) => (await kit.call(null,'/api/join','POST',{name,role})).body;
  const owner = await join('管理員','PO'), other = await join('設計','UX');
  await kit.call(owner.token,'/api/participants/'+other.participant.participantId+'/projects','PUT',{projects:[pj]});
  const get=async()=> (await kit.call(owner.token,url)).body;
  const save=(body,token=owner.token)=>kit.call(token,url,'PUT',body);
  assert.equal((await get()).mode,'auto');
  const step={id:'check',name:'Review',action:'ux',assignee:{kind:'person',id:other.participant.participantId},dependsOn:[],completion:'reviewPassed',skipWhen:'never',approval:{required:false,count:1,allowAuthor:false,eligibleIds:[]}};
  const flow={id:'delivery',name:'Delivery',cardTypes:['工作'],isDefault:true,emergency:false,steps:[step]};
  const input={mode:'configured',confirmProjectName:pj,baseRevision:0,flows:[flow],repositories:[]};
  assert.equal((await save(input,other.token)).status,403);
  const changed=await save(input);
  assert.equal(changed.status,200,JSON.stringify(changed.body));
  assert.equal(changed.body.revision,1);
  assert.equal(selectWorkflow(changed.body,'工作').id,'delivery');
  assert.equal(selectWorkflow(changed.body,'其他',true),null);
  assert.equal((await save(input)).status,409);
  const edit=async steps=> save({...input,baseRevision:1,flows:[{...flow,steps}]});
  assert.equal((await edit([{...step,dependsOn:['check']}])).status,400);
  assert.equal((await edit([{...step,pass:{count:99,minHumans:0,eligibleIds:[]}}])).status,400);
  assert.equal((await edit([{...step,approval:{...step.approval,required:true,count:99}}])).status,400);
  assert.equal((await edit([])).status,200);
  assert.equal((await save({...input,baseRevision:2})).status,400);
  const sample = {...step,id:'new-check'};
  const repository={url:'https://github.com/example/workflow-demo',branch:'main',name:'Demo',primary:true};
  assert.equal((await kit.call(owner.token,url.replace('/workflow','/repo'),'PUT',{items:[repository]})).status,200);
  assert.equal((await save({...input,baseRevision:2,flows:[{...flow,steps:[
    {...sample,id:'draft',name:'Code',action:'develop',completion:'manual'},
    {...sample,id:'submit',name:'Commit',approval:{...step.approval,required:true,eligibleIds:[owner.participant.participantId]},action:'commit',completion:'shaReported',dependsOn:['draft']},
    {...sample,dependsOn:['submit']},
    {...sample,id:'int',name:'Integration tests',action:'integrate',completion:'testsPassed',dependsOn:['new-check','accept']},
    {...sample,id:'accept',name:'UX check',action:'ux',completion:'acceptancePassed',dependsOn:['submit']}
  ]}]})).status,200);
  const agent = await kit.call(owner.token,'/api/my-ais','POST',{name:'WorkflowQA',projects:[pj],roleKey:'QA',role:'QA',duties:'d',style:'s',autonomy:'a',mustConfirm:'m',handoff:'h'});
  const aid=agent.body.participantId;
  assert.ok(aid,JSON.stringify(agent.body));
  const onboarding=await kit.call(owner.token,'/api/my-ais/'+aid+'/onboarding');
  assert.equal(onboarding.status,200);
  assert.ok(onboarding.body.text.includes('流程 v3：照 card_get 的 workflow.next 做'), '接入設定只寫照 card_get 的下一步做');
  const me=await kit.call(await kit.aiToken(aid),'/api/me');
  assert.equal(me.body.projectWorkflows[pj].revision,3);
  const candidate=(await get()).flows[0];
  const contradictory={...sample,approval:{required:true,count:1,allowAuthor:false,eligibleIds:[aid]}};
  assert.equal((await save({...input,baseRevision:3,flows:[{...candidate,steps:[contradictory]}]})).status,400);
  assert.equal((await save({...input,confirmProjectName:undefined,baseRevision:3,flows:[{...candidate,steps:[{...sample,action:'deploy'}]}]})).status,400);
  assert.equal((await save({...input,baseRevision:3,confirmProjectName:pj,flows:[{...candidate,emergency:true,steps:[{...sample,action:'deploy'}]}]})).status,400);
  const {login,js,cdp}=await kit.browser(1280,900);
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:"try { localStorage.setItem('aigile-lang','en'); } catch {}"});
  await login(owner.token,'/p/main/messages');
  await until(()=>js("!!document.querySelector('[data-pset]')"));
  await js("document.querySelector('[data-pset]').click(); document.querySelector('[data-settings-section=workflow]').click(); true");
  await until(()=>js("!!document.querySelector('[data-settings-edit-workflow]')"));
  await js("document.querySelector('[data-settings-edit-workflow]').click();true");
  await until(()=>js("!!document.querySelector('#modal-root .workflow-form')"));
  assert.equal(await js("document.querySelector('.workflow-form').dataset.readonly === 'true'"),false);
  const snapshot = async name => {
    if (!process.env.WORKFLOW_SHOTS) return;
    fs.mkdirSync(process.env.WORKFLOW_SHOTS,{recursive:true});
    const shot=await cdp('Page.captureScreenshot',{format:'png'});
    fs.writeFileSync(path.join(process.env.WORKFLOW_SHOTS,name+'.png'),Buffer.from(shot.result.data,'base64'));
  };
  assert.equal(await js("document.querySelectorAll('.wf-choice input[type=radio]').length"),2);
  assert.equal(await js("document.querySelectorAll('.parallel [data-step-id]').length"),2);
  assert.equal(await js("document.querySelectorAll('[data-flow-template]').length"),4);
  assert.deepEqual(await js("[...document.querySelectorAll('[data-step-id]')].map(b=>Number(b.textContent.split(' · ')[0]))"),[1,2,3,4,5]);
  await js("document.querySelector('[data-step-id=submit]').click();true");
  await js("const count=document.querySelector('aside input[type=number]'); count.value=3;count.dispatchEvent(new Event('input'));document.querySelector('.wf-count').scrollIntoView({block:'center'});true");
  assert.equal(await js("!!document.querySelector('.wf-count.warn')"),true);
  await snapshot('approval-warning');
  await js("const x=document.querySelector('aside input[type=number]');x.value=1;x.dispatchEvent(new Event('input'));document.querySelector('[data-step-id=new-check]').click();true");
  await js("document.querySelector('aside input[type=number]').scrollIntoView({block:'center'});true");
  await js("const field=document.querySelector('aside input[type=number]');field.value=99;field.dispatchEvent(new Event('input'));document.querySelector('.wf-pass-count').scrollIntoView({block:'center'});true");
  assert.equal(await js("!!document.querySelector('.wf-pass-count.warn') && !document.querySelector('aside input[type=number]').validity.valid"),true);
  await snapshot('review-count');
  await js("const d=document.querySelector('.wf-repo');d.open=true;d.scrollIntoView({block:'center'});true");
  await snapshot('repositories');
  await js("document.querySelector('.wf-repo').open=false;const settings=document.querySelector('.wf-settings');settings.open=true;settings.scrollIntoView({block:'center'});true");
  await snapshot('flow-settings');
  await js("document.querySelector('.wf-settings').open=false;document.querySelector('.workflow-layout').scrollIntoView({block:'start'});true");
  await snapshot('desktop');


  await cdp('Emulation.setDeviceMetricsOverride',{width:375,height:812,deviceScaleFactor:1,mobile:true});
  await until(()=>js("document.querySelector('.workflow-form').dataset.readonly === 'true'"));
  if (process.env.WORKFLOW_SHOTS) {
    const height=await js("Math.ceil(document.querySelector('.modal-body').scrollHeight+160)");
    await cdp('Emulation.setDeviceMetricsOverride',{width:375,height:height,deviceScaleFactor:1,mobile:true});
    await js("document.querySelector('.modal-body').scrollTop=0;true");
  }
  assert.equal(await js("getComputedStyle(document.querySelector('.parallel')).gridTemplateColumns.split(' ').length"),1);
  await snapshot('mobile');
  await cdp('Emulation.setDeviceMetricsOverride',{width:375,height:812,deviceScaleFactor:1,mobile:true});
  await until(()=>js(`(() => {
    const row=document.querySelector('.parallel');
    row.scrollIntoView({block:'center',behavior:'instant'});
    const bounds=row.getBoundingClientRect();
    const viewport=document.querySelector('.modal-body').getBoundingClientRect();
    return bounds.height>0 && bounds.top>=Math.max(0,viewport.top) && bounds.bottom<=Math.min(innerHeight,viewport.bottom);
  })()`));
  await snapshot('mobile-parallel');
  await cdp('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  await until(()=>js("document.querySelector('.workflow-form').dataset.readonly === 'false'"));
  await js("document.querySelector('[data-step-id=new-check]').click();document.querySelector('[data-wf-remove-step]').click();true");
  await until(()=>js("!!document.querySelector('.confirm-root [data-ok]')")); // 移除步驟要先確認
  await js("document.querySelector('.confirm-root [data-ok]').click();true");
  await until(()=>js("!document.querySelector('[data-step-id=new-check]')"));
  await js("document.querySelector('[data-step-id=submit]').click();true");
  assert.equal(await js("const required=[...document.querySelectorAll('aside label.wf-switch')].find(l=>/要人同意|approval/i.test(l.textContent)).querySelector('input'); required.checked && !required.disabled"),true);
  await js("document.querySelector('.wf-template-picker').open=true;document.querySelector('.wf-template-picker').scrollIntoView({block:'start'});true");
  assert.match(await js("document.querySelector('[data-flow-template=platform]').closest('section').querySelector('small').textContent"), /提交＋1 則發布請示 · 3 項需同意|Commit plus 1 release request · 3 actions require approval/);
  await snapshot('templates');
  for (const [template,count] of [['platform',7],['simple',4],['strict',8],['blank',0]]) {
    await js(`document.querySelector('[data-flow-template="${template}"]').click();true`);
    assert.equal(await js("document.querySelectorAll('[data-step-id]').length"),count);
  }
  assert.equal(await js("document.querySelectorAll('.workflow-layout nav [data-navigate]').length"),5,'選範本只新增草稿流程');
  await js("document.querySelector('[data-workflow-save]').click();true");
  const saveOutcome=await until(()=>js("!document.querySelector('#modal-root .workflow-form') ? 'saved' : document.querySelector('.workflow-form [role=alert]')?.textContent"));
  assert.equal(saveOutcome,'saved');
  await until(()=>js("document.querySelectorAll('.settings-workflow-steps li').length === 23"));
  const persisted=await get();
  assert.deepEqual(persisted.flows.map(flow=>flow.steps.length),[4,7,4,8,0]);
  assert.equal(new Set(persisted.flows.flatMap(flow=>flow.steps.map(step=>step.id))).size,23);
  console.log('Project workflow revision, access, validation, routing and responsive editor passed');
} finally { await kit.stop(); }
