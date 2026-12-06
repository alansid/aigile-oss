import assert from 'node:assert/strict';
import { findBrowser, startKit, until } from './browser-kit.js';

if (!findBrowser()) { console.log('project-request-inbox-ui-test: skipped (no browser)'); process.exit(0); }
const kit = await startKit('project-request-inbox',{env:{LIVE:'1'}});
try {
  const join = async name=>(await kit.call(null,'/api/join','POST',{name})).body;
  const owner=await kit.deviceJoin('owner','inbox-owner'), reviewer=await join('reviewer'), author=await join('applicant');
  const id = p=>p.participant.participantId;
  async function api(p,path,method,body) {
    const r = await kit.call(p.token,path,method,body);
    assert.ok(r.status<300,method+' '+path+' '+r.status); return r.body;
  }
  const role = value=>api(owner,'/api/participants/'+id(reviewer)+'/workspace-role','PUT',{role:value});
  const policy = value=>api(owner,'/api/workspace/settings','PUT',{createProjects:value});
  await role('admin'); await policy('approval');
  const project = await api(owner,'/api/projects','POST',{name:'ReviewProject',slug:'review-project'});
  await api(owner,'/api/projects/'+encodeURIComponent(project.id)+'/members','POST',{participantIds:[id(reviewer)],role:'member'});
  const base='/api/project-creation-requests';
  const create = name=>api(author,base,'POST',{name,requestId:name,reason:'test'});
  const rows=Array.from({length:51},(_,i)=>'seed-'+String(i).padStart(2,'0'));
  kit.sql('INSERT INTO project_creation_requests (id,workspace_id,requester_id,request_id,name,reason,spec,created_at) VALUES '+
    rows.map(()=>"(?, 'default', ?, ?, ?, 'test', '{}', ?)").join(','),
    ...rows.flatMap((name,i)=>['pcr_'+name,id(author),name,name,new Date(Date.UTC(2025,0,1,0,i)).toISOString()]));
  const {js,login,goto}=await kit.browser();
  const q=s=>'document.querySelector('+JSON.stringify(s)+')';
  const wait=(exp,label)=>until(()=>js(exp),22000,label);
  const click=async s=>{await wait(q(s)+' && !'+q(s)+'.disabled',s); await js(q(s)+'.click();true');};
  const total=n=>wait(q('[data-request-total]')+'?.textContent==='+JSON.stringify(String(n)),'server pending total '+n);
  const none=()=>wait('!document.querySelector("[data-request-inbox]")','review panel cleared');
  await login(reviewer.token,'/hub'); await click('[data-hub-todo-open]'); await total(51);
  await goto('/p/review-project/inbox'); await total(51);
  assert.equal(await js('document.querySelectorAll("[data-review-request]").length'),50);
  await js(`(() => {
    const original=window.fetch.bind(window);
    window.fetch=async (url,init)=>{
      const u=new URL(url,location.origin);
      const hold=window.holdRequest;
      const review=u.pathname==='/api/project-creation-requests' && u.searchParams.get('scope')==='review';
      const match=review && (hold==='next' ? u.searchParams.has('cursor') : hold==='first' && !u.searchParams.has('cursor'));
      if (match) window.holdRequest=null;
      const response=await original(url,init);
      if (match) {
        window.heldStatus=response.status;
        await new Promise(resolve=>{window.releaseRequest=resolve;});
      }
      return response;
    };
    return true;
  })()`);
  const arm=type=>js('window.releaseRequest=null;window.heldStatus=null;window.holdRequest='+JSON.stringify(type)+';true');
  const held=code=>wait('typeof window.releaseRequest==="function" && window.heldStatus==='+code,'captured '+code);
  const release=()=>js('window.releaseRequest();new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  await arm('next'); await click('[data-request-more]'); await held(200);
  const extra=await create('live-extra'); await total(52); await release();
  await wait('document.querySelectorAll("[data-review-request]").length===52','next page retained during live refresh');
  assert.equal(await js('new Set([...document.querySelectorAll("[data-review-request]")].map(b=>b.dataset.reviewRequest)).size'),52);
  await api(author,base+'/'+extra.id+'/withdraw','POST',{}); await total(51);
  await arm('first'); await click('[data-nav=inbox]'); await held(200);
  await role('member'); await click('[data-nav=inbox]'); await none(); await release();
  assert.equal(await js('!!document.querySelector("[data-request-inbox]")'),false);
  await arm('first'); await click('[data-nav=inbox]'); await held(403);
  await role('admin'); await click('[data-nav=inbox]'); await total(51); await release(); await total(51);
  const candidate=await create('my-live-request'); await total(52);
  await login(author.token,'/hub'); await click('[data-my-project-requests]');
  const myRow='[data-request-row]';
  const hasStatus=label=>wait('[...document.querySelectorAll('+JSON.stringify(myRow)+')].some(row=>row.textContent.includes("my-live-request") && row.textContent.includes('+JSON.stringify(label)+'))',label);
  await hasStatus('待審核');
  await api(owner,base+'/'+candidate.id+'/reject','POST',{reason:'needs details'}); await hasStatus('已拒絕');
  await login(reviewer.token,'/p/review-project/inbox'); await total(51);
  await policy('admins'); await none();
  console.log('project-request-inbox-ui-test: server totals, live changes, overlapping pagination, stale 200 and 403, and applicant history passed');
} finally { await kit.stop(); }
