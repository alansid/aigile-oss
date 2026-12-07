import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startKit, until } from './browser-kit.js';
import { pollOnce, writeConfig } from '../packages/aigile-launcher/src/launcher-core.js';
const kit=await startKit('launcher-folder-ui');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'aigile-ui-test-'));
try {
 const call=async(token,route,method,body)=>{const r=await kit.call(token,route,method,body);assert.ok(r.status<300,route+' '+r.status);return r.body;};
 const owner=await call(null,'/api/join','POST',{name:'Owner',role:'PO'});
 const ai=await call(owner.token,'/api/my-ais','POST',{projects:['預設專案'],roleKey:'PG',role:'PG',name:'UiTest',duties:'t',style:'t',autonomy:'t',mustConfirm:'t',handoff:'t'});
 const {otp}=await call(owner.token,'/api/launcher/otp','POST');
 const folder=path.join(root,'old'),chosen=path.join(root,'new'),home=path.join(root,'device');fs.mkdirSync(folder);fs.mkdirSync(chosen);
 const pc=await call(null,'/api/launcher/pair','POST',{otp,name:'TestPC',platform:'win32',workspace:folder});
 writeConfig({base:kit.BASE,token:pc.token},home);
 await pollOnce({home});
 const {js,cdp,login}=await kit.browser(1280,900); await login(owner.token,'/my-ai');
 const click=async selector=>until(()=>js(`(()=>{const b=document.querySelector(${JSON.stringify(selector)});if(!b)return false;b.click();return true})()`),15000,selector);
 await click('[data-ma="'+ai.participantId+'"] .ma-more');await click('.ma-menu [data-act="local-change"]');
 await until(()=>js('!!document.querySelector(".ma-launch-dialog[open] [data-pick-folder]")'));
 assert.equal(await js('document.documentElement.scrollWidth <= innerWidth'),true);
 if (process.env.PLAT720_SHOTS) {fs.mkdirSync(process.env.PLAT720_SHOTS,{recursive:true});const shot=await cdp('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(process.env.PLAT720_SHOTS,'select-before.png'),Buffer.from(shot.result.data,'base64'));}
 await click('[data-pick-folder]');
 await until(async()=>((await kit.call(owner.token,'/api/launchers/'+pc.launcherId+'/folder-request')).body.status==='pending'));
 await pollOnce({home,localDialog:async()=>({ok:true,folder:chosen})});
 await until(()=>js('document.querySelector(".ma-launch-dialog [name=folder]").value === '+JSON.stringify(fs.realpathSync(chosen))),10000,'selected folder');
 assert.equal(await js('document.documentElement.scrollWidth <= innerWidth'),true);
 await cdp('Emulation.setDeviceMetricsOverride',{width:375,height:850,deviceScaleFactor:1,mobile:false});
 assert.equal(await js('document.documentElement.scrollWidth <= innerWidth'),true);
 await cdp('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
 if (process.env.PLAT720_SHOTS) {const shot=await cdp('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(process.env.PLAT720_SHOTS,'select-after.png'),Buffer.from(shot.result.data,'base64'));}
 await js(`(()=>{const original=window.fetch;window.fetch=async (...args)=>{if(String(args[0]).includes('/launch') && args[1]?.method==='POST') await new Promise(r=>{window.__releaseLaunch=r;});return original(...args)};})()`);
 await js(`(()=>{const t=document.querySelector('.ma-launch-dialog [name=tool]');t.value='claude';t.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('.ma-launch-dialog form').requestSubmit()})()`);
 await until(()=>js('typeof window.__releaseLaunch === "function"'),10000,'delayed launch request');
 assert.equal(await js(`(()=>{const d=document.querySelector('.ma-launch-dialog');const e=new Event('cancel',{cancelable:true});d.dispatchEvent(e);return e.defaultPrevented && d.open && document.querySelector('[data-cancel]').disabled})()`),true);
 await js('window.__releaseLaunch()');
 await until(()=>js('!!document.querySelector("[data-launch-progress]")'),10000,'launch progress');
 let allow;const waiting = pollOnce({home,spawnTerminal:async()=>assert.fail('cancelled request must not launch'),localDialog:async()=>new Promise(resolve=>{allow=resolve;})});
 await until(()=>!!allow,10000,'local confirmation');
 await until(()=>js('document.querySelector("[data-launch-progress]")?.textContent.includes(String.fromCharCode(0x5141,0x8a31))'),10000,'waiting for confirmation');
 if (process.env.PLAT720_SHOTS) {const shot=await cdp('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(process.env.PLAT720_SHOTS,'confirm-wait.png'),Buffer.from(shot.result.data,'base64'));}
 await js(`document.querySelector('.ma-launch-dialog').dispatchEvent(new Event('cancel',{cancelable:true}))`);await until(()=>js('!document.querySelector(".ma-launch-dialog[open]")'),10000,'cancel complete');allow({ok:true});const res=await waiting;assert.equal(res.results[0].detail,'request_expired');
 console.log('legacy folder picker UI test passed');
} finally {await kit.stop();fs.rmSync(root,{recursive:true,force:true});}
