import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { startKit, until } from './browser-kit.js';

const kit = await startKit('launcher-pairing');
try {
  const owner = (await kit.call(null, '/api/join', 'POST', {name:'Owner',role:'PO'})).body;
  const call = async (token, route, method, body) => {
    const response = route === '/api/launcher/poll' ? await fetch(kit.BASE + route, {headers:{Authorization:'Bearer '+token,'X-Aigile-Local-Consent':'1'}}).then(async r=>({status:r.status,body:await r.json()})) : await kit.call(token, route, method, body);
    assert.ok(response.status < 300, route + ': ' + response.status + ' ' + (response.body?.error?.message || ''));
    return response.body;
  };
  const create = name => call(owner.token, '/api/my-ais', 'POST', {projects:['預設專案'],roleKey:'PG',role:'PG',name,duties:'test',style:'test',autonomy:'test',mustConfirm:'test',handoff:'test'});
  const first = await create('DemoOne'), second = await create('DemoTwo');
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'aigile-fixture-work-')));
  const {js,cdp,goto,login} = await kit.browser(1280,900);
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.setItem('aigile-lang','en')"});
  await login(owner.token,'/my-ai');
  const clickWhenReady = (selector, label) => until(() => js(`(() => {
    const button = document.querySelector(${JSON.stringify(selector)});
    if (!button) return false;
    button.click();
    return true;
  })()`), 15000, label);
  const pickCodex = async () => { await clickWhenReady("[data-testid=launch-tool]", "tool"); await clickWhenReady("[role=option][data-value=codex]", "Codex"); };
  const clickFolder = target => until(() => js(`(() => {
    const folder = [...document.querySelectorAll('.ma-folder-row')].find(r => r.querySelector('code')?.textContent === ${JSON.stringify(target)});
    if (!folder) return false;
    folder.querySelector('details').open = true;
    folder.querySelector('button.danger-outline').click();
    return true;
  })()`), 15000, 'unregister folder');
  const selector = '[data-ma="'+first.participantId+'"] .ma-more';
  const openLaunch = async row => { await until(() => js(`!!document.querySelector(${JSON.stringify(row)})`), 15000, 'AI menu'); await js(`document.querySelector(${JSON.stringify(row)}).dispatchEvent(new PointerEvent("pointerdown", {bubbles:true,button:0,pointerType:"mouse"}));true`); await clickWhenReady('[data-testid="ai-menu-local-change"]', 'change computer'); };
  await openLaunch(selector);
  await until(()=>js('!!document.querySelector(".ma-launch-dialog[role=dialog]")'));
  const cliVersion = JSON.parse(fs.readFileSync(path.resolve(process.env.LAUNCHER_CLI_DIR || 'packages/aigile-launcher', 'package.json'), 'utf8')).version;
  const cli = 'npx --yes aigile-cli@' + cliVersion;
  // New computer: the page shows the command with a one-time code; there is no code input
  await until(()=>js('document.querySelector("[data-pair] code").textContent.includes("--otp")'),10000,'otp command');
  const pairLine = await js('document.querySelector("[data-pair] code").textContent');
  assert.ok(pairLine.endsWith(' | ' + cli + ' ' + kit.BASE + ' --otp-stdin'), 'pair command uses stdin');
  assert.match(pairLine.split(' ')[1], /^[A-HJKMNP-Z2-9]{8}$/);
  assert.equal(await js('!!document.querySelector(".ma-launch-dialog input[name=pairCode]")'), false);
  const screenshot = async name => {
    if (!process.env.LAUNCHER_SHOTS) return;
    fs.mkdirSync(process.env.LAUNCHER_SHOTS,{recursive:true});
    const shot = await cdp('Page.captureScreenshot',{format:'png'});
    fs.writeFileSync(path.join(process.env.LAUNCHER_SHOTS,name+'.png'),Buffer.from(shot.result.data,'base64'));
  };
  assert.ok(await js('document.querySelector(".ma-launch-dialog [type=submit]").disabled'));

  for (const width of [1280,375]) {
    await cdp('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:1,mobile:false});
    assert.ok(await js('document.documentElement.scrollWidth <= innerWidth + 1'));
    assert.ok(await js('document.querySelector(".ma-launch-dialog").scrollWidth <= document.querySelector(".ma-launch-dialog").clientWidth + 1'));
    assert.ok(await js('document.querySelector(".ma-launch-dialog footer").getBoundingClientRect().bottom <= innerHeight+1'));
    if (process.env.LAUNCHER_SHOTS) {
      fs.mkdirSync(process.env.LAUNCHER_SHOTS,{recursive:true});
      const shot = await cdp('Page.captureScreenshot',{format:'png'});
      fs.writeFileSync(path.join(process.env.LAUNCHER_SHOTS,'pair-'+width+'.png'),Buffer.from(shot.result.data,'base64'));
    }
  }
  // The computer runs the command (here: the pairing API); the page shows which computer paired, then Start
  const otp = pairLine.split(' ')[1];
  const device = await call(null,'/api/launcher/pair','POST',{otp,name:'Demo laptop',platform:'win32',workspace:folder});
  await call(device.token,'/api/launcher/poll');
  await until(()=>js('[...document.querySelectorAll(".ma-launch-dialog [role=status]")].some(node=>node.textContent.includes("Demo laptop"))'),10000,'paired notice');
  assert.equal(await js('document.querySelector("[data-testid=launch-device]").dataset.value'), device.launcherId);
  assert.equal(await js('document.querySelector("[data-testid=launch-folder]").dataset.value'), folder);
  await screenshot('paired');
  await pickCodex();
  await clickWhenReady("[data-testid=launch-go]", "start");
  // The progress dialog waits for the paired computer and the AI to report back.
  // Poll and complete the first job before waiting for the user to close it.
  const firstJob = await until(async () => (await call(device.token,'/api/launcher/poll')).jobs.find(j => j.aiId === first.participantId), 15000, 'first launch job');
  assert.ok(firstJob.requiresLocalConsent, 'a new binding requires local consent');
  const folderState = (await call(owner.token, '/api/launcher')).launchers[0].folderUsage.find(x => x.folder === folder);
  assert.ok(folderState?.generation, 'paired folder has a generation');
  await call(device.token, '/api/launcher/jobs/'+firstJob.id+'/approval/claim', 'POST', {});
  await call(device.token, '/api/launcher/jobs/'+firstJob.id+'/approval/accept', 'POST', {generation:folderState.generation});
  const setup = await fetch(kit.BASE+'/api/launcher/jobs/'+firstJob.id+'/setup', {method:'POST',headers:{Authorization:'Bearer '+device.token,'Content-Type':'application/json'},body:JSON.stringify({folder})});
  assert.equal(setup.status, 200, 'the approved computer can claim setup');
  await call(device.token, '/api/launcher/jobs/'+firstJob.id+'/ack', 'POST', {status:'opened'});
  await new Promise(resolve => setTimeout(resolve, 20));
  await call(kit.aiToken(first.participantId), '/api/me');
  await until(()=>js('document.querySelector(\'[data-testid="launch-progress"]\')?.textContent.includes("Started and connected")'),15000,'launch connected');
  await js('[...document.querySelectorAll(".ma-launch-dialog button")].find(b=>b.textContent.trim()==="Done").click()');
  await until(()=>js('!document.querySelector(".ma-launch-dialog")'));
  // The simulated first window has finished; the later offline checks start clean.
  await call(device.token, '/api/launcher/jobs/'+firstJob.id+'/closed', 'POST', {});
  kit.sql('UPDATE participants SET last_seen_at = 0 WHERE id = ?', first.participantId);
  const state = await call(owner.token,'/api/launcher');
  assert.deepEqual(state.launchers[0].folders,[folder]);
  assert.equal(state.ais[first.participantId].launcherId,device.launcherId);
  await call(owner.token,'/api/my-ais/'+second.participantId+'/launch','POST',{launcherId:device.launcherId,folder,tool:'claude'});
  await call(owner.token,'/api/ai-tools/transport','PUT',{transport:'rest'});
  const poll = await call(device.token,'/api/launcher/poll');
  assert.ok(poll.jobs.some(j => j.aiId === second.participantId && j.id !== firstJob.id), 'second AI has its own job');
  const localRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aigile-fixture-device-'));
  const config = path.join(localRoot, 'device');
  fs.mkdirSync(config);
  fs.writeFileSync(path.join(config, 'config.json'), JSON.stringify({base:kit.BASE, token:device.token}));
  const pkg = path.resolve(process.env.LAUNCHER_CLI_DIR || 'packages/aigile-launcher');
  execFileSync(process.execPath,[path.join(pkg,'scripts/pack-runtime.mjs'),'--dev']);
  const localJob = poll.jobs.find(j => j.aiId === second.participantId);
  const env = {...process.env,AIGILE_HOME:localRoot,CODEX_HOME:localRoot,AIGILE_LAUNCHER_HOME:config};
  await promisify(execFile)(process.execPath,[path.join(pkg,'bin/aigile-launcher.mjs'),'add'],{cwd:folder,env});
  const {executeLaunchJob} = await import(pathToFileURL(path.join(pkg,'src/launcher-core.js')).href);
  const rejected = await executeLaunchJob(localJob,{home:config,base:kit.BASE,token:device.token,
    fetchFn:async url => url.endsWith('/api/health') ? Response.json({launcherVersions:{min:'2.0.0',max:'2.0.0'}}) : Response.json({}),
    spawnTerminal:()=>assert.fail('incompatible launcher started')});
  assert.equal(rejected.detail,'launcher_update_required');
  const agentRoot = path.join(folder,'.aigile',localJob.agent);
  fs.mkdirSync(agentRoot,{recursive:true});
  const foreground = path.join(agentRoot, 'foreground.lock');
  const localFetch = async url => url.endsWith('/api/health') ? Response.json({launcherVersions:{min:'1.0.0',max:'9.0.0'}}) : Response.json({});
  fs.writeFileSync(foreground, String(process.pid));
  const lockJob = { ...localJob, tool: 'codex' };
  const liveLock = await executeLaunchJob(lockJob, {home:config,base:kit.BASE,token:device.token,fetchFn:localFetch,
    spawnTerminal:()=>assert.fail('活著的前景不能重複啟動')});
  assert.equal(liveLock.detail, 'window_still_open');
  fs.writeFileSync(foreground, '2147483647');
  let spawnedAfterStale = false;
  const staleLock = await executeLaunchJob(lockJob, {home:config,base:kit.BASE,token:device.token,fetchFn:localFetch,localDialog:async()=>({ok:true}),
    spawnTerminal:async()=>{ spawnedAfterStale = true; }});
  assert.equal(staleLock.status, 'opened'); assert.equal(spawnedAfterStale, true);
  fs.rmSync(foreground);
  fs.writeFileSync(path.join(agentRoot,'.token'),second.token);
  const legacyEnv = path.join(agentRoot,'watcher.env');
  fs.writeFileSync(legacyEnv,'AIGILE_BASE=https://unrelated.invalid\n');
  let output;
  const launched = await executeLaunchJob(localJob,{home:config,base:kit.BASE,token:device.token,localDialog:async()=>({ok:true}),
    spawnTerminal:async spec => {
      assert.equal(spec.cwd,folder);
      assert.equal(spec.args[0],path.join(pkg,'runtime/oss/aigile-start.mjs'));
      await assert.rejects(promisify(execFile)(spec.cmd,[...spec.args,'--no-launch'],{cwd:spec.cwd,env}), err => err.stdout.includes('其他接入身分'));
      fs.writeFileSync(legacyEnv,'AIGILE_BASE='+kit.BASE+'\n');
      output = await promisify(execFile)(spec.cmd,[...spec.args,'--no-launch'],{cwd:spec.cwd,env});
    }});
  assert.equal(launched.status,'opened');
  assert.ok(output.stdout.includes('--no-launch'));
  assert.ok(fs.readFileSync(path.join(agentRoot,'.token'),'utf8').trim() === second.token,'same-origin legacy credential should be retained');
  assert.doesNotMatch(fs.readFileSync(path.join(agentRoot,'onboarding.md'),'utf8'),/下載 .*aigile-setup\.mjs/);
  assert.equal(fs.readFileSync(path.join(folder,'.aigile/watcher/poll.mjs'),'utf8'),fs.readFileSync(path.join(pkg,'runtime/oss/poll.mjs'),'utf8'));
  await call(owner.token,'/api/my-ais/'+second.participantId+'/launcher','DELETE');
  assert.equal((await call(owner.token,'/api/launcher')).ais[first.participantId].registered,true);
  const third = await create('DemoThree');
  const secondSelector = '[data-ma="'+third.participantId+'"] .ma-more';
  const openSecond = async () => {
    await js('[...document.querySelectorAll(".ma-launch-dialog button")].find(b=>b.textContent.trim()==="Cancel")?.click()');
    await goto('/my-ai');
    await openLaunch(secondSelector);
    await until(()=>js('!!document.querySelector(".ma-launch-dialog[role=dialog]")'));
  };
  await cdp('Emulation.setDeviceMetricsOverride',{width:1280,height:850,deviceScaleFactor:1,mobile:false});
  await openSecond();
  assert.equal(await js('document.querySelector("[data-testid=launch-tool]").dataset.value'),'');
  assert.ok(await js('!document.querySelector(".ma-launch-dialog footer").textContent.includes("Token")'));
  await screenshot('registered');
  kit.sql('UPDATE launcher_folders SET folder=? WHERE launcher_id=?','D:/updated',device.launcherId);
  await pickCodex(); await clickWhenReady("[data-testid=launch-go]", "start");
  await until(()=>js('!!document.querySelector("[data-folder-warning]")'));
  await screenshot('folder-changed');
  kit.sql('UPDATE launcher_folders SET folder=? WHERE launcher_id=?',folder,device.launcherId);
  // A paired computer rerun with a new code keeps its record
  const again = await call(owner.token,'/api/launcher/otp','POST');
  assert.equal((await call(null,'/api/launcher/pair','POST',{otp:again.otp,deviceToken:device.token,folderControl:1,name:'Demo laptop',platform:'win32',workspace:folder})).launcherId, device.launcherId);
  assert.equal((await call(owner.token,'/api/launcher')).launchers.length, 1);
  kit.sql('UPDATE launchers SET last_seen_at = 0 WHERE id = ?',device.launcherId);
  kit.sql("UPDATE launcher_jobs SET status='timeout' WHERE ai_id=? AND status='pending'",first.participantId);
  await openSecond();
  await until(()=>js('!!document.querySelector(".ma-launch-dialog [data-offline]")'));
  const offlineRow = '[data-ma="' + first.participantId + '"] .ma-row';
  assert.match(await js(`document.querySelector(${JSON.stringify(offlineRow)}).textContent`), /offline/i);
  assert.equal(await js(`!!document.querySelector(${JSON.stringify(offlineRow + ' [data-act="local-launch"]')})`), false, 'An offline computer cannot start an AI');
  assert.ok(await js('document.querySelector(".ma-launch-dialog [type=submit]").disabled'));
  assert.equal(await js('document.querySelector(".ma-launch-dialog [data-offline] code").textContent'), cli + ' start ' + kit.BASE);
  await screenshot('offline');
  // The launcher comes back; the dialog turns online by itself
  kit.sql('UPDATE launchers SET last_seen_at = ? WHERE id = ?',Date.now(),device.launcherId);
  await until(()=>js('!document.querySelector(".ma-launch-dialog [data-offline]")'),10000,'device back online');
  kit.sql('UPDATE launchers SET last_seen_at = 0 WHERE id = ?',device.launcherId);
  await js('[...document.querySelectorAll(".ma-launch-dialog button")].find(b=>b.textContent.trim()==="Cancel")?.click()');
  const removeUrl = '/api/launchers/' + device.launcherId + '/unregister-folder';
  const binding = {jobId: localJob.id, folder};
  const checkBinding = () => call(second.token, '/api/me/launcher-binding', 'POST', binding);
  const previousGeneration = state.launchers[0].folderUsage[0].generation;
  assert.equal((await kit.call(owner.token, removeUrl, 'POST', {folder,generation:previousGeneration,confirmedAiIds:[]})).body.error.code,'UPGRADE_REQUIRED');
  const generation = (await call(owner.token,'/api/launcher')).launchers[0].folderUsage[0].generation;
  const confirmed = { folder, generation, confirmedAiIds: [first.participantId, second.participantId] };
  const outsider = await call(null, '/api/join', 'POST', { name: 'AnotherOwner', role: 'PG' });
  assert.equal((await kit.call(outsider.token, removeUrl, 'POST', confirmed)).status, 404);
  kit.sql("UPDATE launcher_jobs SET status='opened', window_closed_at=NULL WHERE launcher_id=?",device.launcherId);
  assert.equal((await kit.call(owner.token, removeUrl, 'POST', confirmed)).status, 409);
  await clickWhenReady('.ma-computers-head button', 'manage devices');
  await clickFolder(folder);
  await until(()=>js('!!document.querySelector(".ma-unregister[role=dialog]")'));
  await js('document.querySelector(".ma-unregister input").click()');
  assert.ok(await js('document.querySelector(".ma-unregister [type=submit]").disabled'));
  for (const width of [1280, 375]) {
    await cdp('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:1,mobile:false});
    assert.ok(await js('document.querySelector(".ma-unregister").scrollWidth <= document.querySelector(".ma-unregister").clientWidth + 1'));
    await screenshot('manual-close-' + width);
  }
  kit.sql("UPDATE launcher_jobs SET window_closed_at=? WHERE launcher_id=?",Date.now(),device.launcherId);
  await js('document.querySelector(".ma-unregister .ma-launch-body button").click()');
  await until(()=>js('!document.querySelector(".ma-unregister .ma-launch-body button")'));
  await js('document.querySelector(".ma-unregister footer button[type=button]").click()');
  const latest = await call(owner.token, '/api/launcher');
  confirmed.confirmedAiIds = latest.launchers[0].ais.filter(a=>a.folder === folder).map(a=>a.aiId);
  assert.equal((await checkBinding()).bound, confirmed.confirmedAiIds.includes(second.participantId));
  kit.sql("UPDATE launcher_jobs SET status='opened',window_closed_at=NULL,stop_hash='fixture',ai_id=? WHERE id=?",first.participantId,localJob.id);
  const stopping = await call(owner.token,removeUrl,'POST',{...confirmed,sessionIds:[localJob.id]});
  assert.ok(stopping.stopping && stopping.removalId);
  const receiptUrl = '/api/launchers/'+device.launcherId+'/folder-removals/'+stopping.removalId;
  assert.equal((await call(owner.token,'/api/launcher')).launchers[0].folderUsage[0].removalId,stopping.removalId);
  assert.equal((await call(owner.token,receiptUrl)).stopping,true);
  assert.equal((await kit.call(owner.token,'/api/my-ais/'+second.participantId+'/launch','POST',{launcherId:device.launcherId,folder,tool:'claude'})).body.error.code,'REMOVAL_PENDING');
  assert.equal((await kit.call(outsider.token,receiptUrl+'/withdraw','POST',{})).status,404);
  await call(owner.token,receiptUrl+'/withdraw','POST',{});
  kit.sql("UPDATE launcher_jobs SET window_closed_at=?,ai_id=? WHERE id=?",Date.now(),second.participantId,localJob.id);
  await call(device.token,'/api/launcher/poll');
  assert.equal((await kit.call(owner.token,receiptUrl)).status,404);
  assert.ok((await call(owner.token,'/api/launcher')).launchers[0].folders.includes(folder));

  assert.equal((await kit.call(owner.token, removeUrl, 'POST', {...confirmed,confirmedAiIds:['different']})).status, 409);
  assert.equal((await call(owner.token,removeUrl,'POST',confirmed)).untied, confirmed.confirmedAiIds.length);
  const cleared = await call(owner.token, '/api/launcher');
  assert.equal((await checkBinding()).bound, false);
  assert.deepEqual(cleared.launchers[0].folders, []);
  const pendingRemoval = (await call(device.token, '/api/launcher/poll')).removals[0];
  assert.equal(pendingRemoval.generation, generation);
  await promisify(execFile)(process.execPath,[path.join(pkg,'bin/aigile-launcher.mjs'),'add'],{cwd:folder,env});
  const replacement = (await call(owner.token, '/api/launcher')).launchers[0].folderUsage[0];
  assert.notEqual(replacement.generation,generation);
  assert.equal((await kit.call(owner.token,removeUrl,'POST',confirmed)).status,409);
  const {pollOnce} = await import(pathToFileURL(path.join(pkg,'src/launcher-core.js')).href);
  await pollOnce({home:config,spawnTerminal:()=>assert.fail('unexpected launch')});
  assert.deepEqual((await call(device.token,'/api/launcher/poll')).removals,[]);
  const listed = await promisify(execFile)(process.execPath,[path.join(pkg,'bin/aigile-launcher.mjs'),'list'],{cwd:folder,env});
  assert.ok(listed.stdout.includes(folder));
  await call(owner.token,removeUrl,'POST',{folder,generation:replacement.generation,confirmedAiIds:[]});
  await pollOnce({home:config,spawnTerminal:()=>assert.fail('unexpected launch')});
  const afterRemoval = await promisify(execFile)(process.execPath,[path.join(pkg,'bin/aigile-launcher.mjs'),'list','--json'],{cwd:folder,env});
  assert.deepEqual(JSON.parse(afterRemoval.stdout).items,[]);
  assert.ok(fs.existsSync(agentRoot));
  await promisify(execFile)(process.execPath,[path.join(pkg,'bin/aigile-launcher.mjs'),'add'],{cwd:folder,env});
  const fakeCli = path.join(localRoot,'fixture-cli.mjs');
  fs.writeFileSync(fakeCli,'setInterval(() => {}, 1000)');
  // The existing fixture watcher is already running under this fixture's credential.
  fs.writeFileSync(path.join(agentRoot,'watcher.pid'),String(process.pid));
  const launch = await call(owner.token,'/api/my-ais/'+second.participantId+'/launch','POST',{launcherId:device.launcherId,folder,tool:'claude'});
  const job = (await call(device.token,'/api/launcher/poll')).jobs.find(j=>j.id===launch.job.id);
  let terminal;
  await executeLaunchJob(job,{home:config,base:kit.BASE,token:device.token,localDialog:async()=>({ok:true}),spawnTerminal:async spec=>{
    terminal = promisify(execFile)(spec.cmd,spec.args,{cwd:folder,env:{...env,AIGILE_CLAUDE_BIN:fakeCli},timeout:30000});
    terminal.catch(()=>{});
  }});
  const snapshot = async () => (await call(owner.token,'/api/launcher')).launchers[0];
  await until(async ()=>(await snapshot()).ais.some(a=>a.aiId===second.participantId && a.canStop),15000,'authenticated session');
  const current = await snapshot();
  const removeSession = {folder,generation:current.folderUsage[0].generation,confirmedAiIds:[second.participantId],sessionIds:[job.id]};
  const wrongKey = await kit.call(device.token,'/api/launcher/jobs/'+job.id+'/session','POST',{key:'0'.repeat(64),closed:true});
  assert.equal(wrongKey.status,409);
  await goto('/my-ai');
  await clickWhenReady('.ma-computers-head button', 'manage devices');
  for (const width of [375,1280]) {
    await cdp('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:1,mobile:false});
    await js('document.querySelector(".ma-computer").scrollIntoView({block:"center"})');
    assert.ok(await js('document.documentElement.scrollWidth<=innerWidth+1'));
    await screenshot('folder-management-'+width);
  }
  await clickFolder(folder);
  await until(()=>js('!!document.querySelector(".ma-unregister[role=dialog]")'));
  await js('document.querySelector(".ma-unregister input").click()');
  assert.equal(await js('document.querySelector(".ma-unregister [type=submit]").disabled'),false);
  for (const width of [1280,375]) {
    await cdp('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:1,mobile:false});
    await screenshot('stop-confirm-'+width);
  }
  await js('document.querySelector(".ma-unregister form").requestSubmit()');
  await assert.rejects(terminal, e => e.code === 75, 'stopped from the web');
  await until(async () => {
    // The fixture has no background launcher loop. Drive the same poll that finalizes pending removals.
    await call(device.token, '/api/launcher/poll');
    return (await snapshot()).folders.length === 0;
  }, 15000, 'automatic unregistration after confirmed exit');
  assert.ok(fs.existsSync(fakeCli));
  // A missing legacy folder can be removed only after the owner confirms every listed window.
  const moved = folder + '-moved';
  kit.sql("INSERT INTO launcher_folders (launcher_id,folder,generation) VALUES (?,?,'legacy')",device.launcherId,moved);
  kit.sql("UPDATE launcher_jobs SET folder=?, status='opened',window_closed_at=NULL WHERE id=?",moved,job.id);
  const legacy = {folder:moved,generation:'legacy',confirmedAiIds:[],sessionIds:[]};
  assert.equal((await kit.call(owner.token,removeUrl,'POST',legacy)).body.error.code,'UPGRADE_REQUIRED');
  assert.equal((await kit.call(owner.token,removeUrl,'POST',{...legacy,manuallyClosed:true})).status,409);
  await goto('/my-ai');
  await clickWhenReady('.ma-computers-head button', 'manage devices');
  await clickFolder(moved);
  await until(()=>js('!!document.querySelector(".ma-unregister input[type=checkbox]")'));
  assert.ok(await js('document.querySelector(".ma-unregister [type=submit]").disabled'));
  await js('document.querySelector(".ma-unregister input[type=checkbox]").click(); document.querySelector(".ma-unregister form").requestSubmit()');
  await until(async()=>!(await snapshot()).folders.includes(moved));
  await login(owner.token, '/my-ai');
  await until(()=>js('!!document.querySelector('+JSON.stringify(secondSelector)+')'));
  await openLaunch(secondSelector);
  await until(()=>js('!!document.querySelector(".ma-launch-dialog[role=dialog] [data-add]:not([hidden])")'),15000,'online device without folders');
  const freshFolder = fs.realpathSync(fs.mkdtempSync(path.join(localRoot, 'new-work-')));
  await clickWhenReady('[data-add] [data-testid=launch-pick-folder]', 'choose a new folder');
  await until(async () => (await call(owner.token, '/api/launchers/'+device.launcherId+'/folder-request')).status === 'pending', 10000, 'folder request');
  await pollOnce({home:config,localDialog:async()=>({ok:true,folder:freshFolder}),spawnTerminal:()=>assert.fail('unexpected launch')});
  await until(()=>js('document.querySelector(".ma-launch-dialog [data-testid=launch-folder]").dataset.value === '+JSON.stringify(freshFolder)),10000,'new folder selected');
  assert.ok((await snapshot()).folders.includes(freshFolder));
  console.log('Launcher OTP pairing, shared folder, unbind and responsive layout passed');
} finally { await kit.stop(); }
