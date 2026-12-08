import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startKit, until } from './browser-kit.js';
import { pollOnce, writeConfig } from '../packages/aigile-launcher/src/launcher-core.js';
execFileSync(process.execPath, [fileURLToPath(new URL('../packages/aigile-launcher/scripts/pack-runtime.mjs', import.meta.url)), '--dev']);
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
 const trigger='[data-ma="'+ai.participantId+'"] [data-testid="ai-more"]';
 await until(()=>js(`!!document.querySelector(${JSON.stringify(trigger)})`),15000,trigger);
 await js(`document.querySelector(${JSON.stringify(trigger)}).dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,pointerType:'mouse'}));true`);
 await click('[data-testid="ai-menu-local-change"]');
 await until(()=>js('!!document.querySelector(\'.ma-launch-dialog [data-testid="launch-pick-folder"]\')'));
 assert.equal(await js('document.documentElement.scrollWidth <= innerWidth'),true);
 if (process.env.PLAT720_SHOTS) {fs.mkdirSync(process.env.PLAT720_SHOTS,{recursive:true});const shot=await cdp('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(process.env.PLAT720_SHOTS,'select-before.png'),Buffer.from(shot.result.data,'base64'));}
 await click('[data-testid="launch-pick-folder"]');
 await until(async()=>((await kit.call(owner.token,'/api/launchers/'+pc.launcherId+'/folder-request')).body.status==='pending'));
 await pollOnce({home,localDialog:async()=>({ok:true,folder:chosen})});
 await until(()=>js('document.querySelector(".ma-launch-dialog [data-folder-path]")?.title === '+JSON.stringify(fs.realpathSync(chosen))),10000,'selected folder');
 assert.equal(await js('document.documentElement.scrollWidth <= innerWidth'),true);
 await cdp('Emulation.setDeviceMetricsOverride',{width:375,height:850,deviceScaleFactor:1,mobile:false});
 assert.equal(await js('document.documentElement.scrollWidth <= innerWidth'),true);
 await cdp('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
 if (process.env.PLAT720_SHOTS) {const shot=await cdp('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(process.env.PLAT720_SHOTS,'select-after.png'),Buffer.from(shot.result.data,'base64'));}
 await js(`(()=>{const original=window.fetch;window.fetch=async (...args)=>{if(String(args[0]).includes('/launch') && args[1]?.method==='POST') await new Promise(r=>{window.__releaseLaunch=r;});return original(...args)};})()`);
 await click('[data-testid="launch-tool"]');
 await click('[role="option"][data-value="claude"]');
 await click('[data-testid="launch-go"]');
 await until(()=>js('typeof window.__releaseLaunch === "function"'),10000,'delayed launch request');
 assert.equal(await js(`document.querySelector('[data-testid="launch-go"]').disabled`),true);
 await js('window.__releaseLaunch()');
 await until(()=>js('!!document.querySelector("[data-launch-progress]")'),10000,'launch progress');
 let allow;const waiting = pollOnce({home,spawnTerminal:async()=>assert.fail('cancelled request must not launch'),localDialog:async()=>new Promise(resolve=>{allow=resolve;})});
 await until(()=>!!allow,10000,'local confirmation');
 await until(()=>js('document.querySelector("[data-launch-progress]")?.textContent.includes(String.fromCharCode(0x5141,0x8a31))'),10000,'waiting for confirmation');
 if (process.env.PLAT720_SHOTS) {const shot=await cdp('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(process.env.PLAT720_SHOTS,'confirm-wait.png'),Buffer.from(shot.result.data,'base64'));}
 await js(`Array.from(document.querySelectorAll('.ma-launch-dialog button')).find(b=>/取消等待|Stop waiting/.test(b.textContent)).click()`);await until(()=>js('!document.querySelector(".ma-launch-dialog")'),10000,'cancel complete');allow({ok:true});const res=await waiting;assert.equal(res.results[0].detail,'request_expired');
 console.log('legacy folder picker UI test passed');
} finally {await kit.stop();fs.rmSync(root,{recursive:true,force:true});}
