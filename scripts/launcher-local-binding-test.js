import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ensureLocalBinding } from '../packages/aigile-launcher/src/local-binding.js';
const root=fs.mkdtempSync(path.join(os.tmpdir(),'aigile-binding-test-'));
try {
 const folder=path.join(root,'work'), home=path.join(root,'device'); fs.mkdirSync(folder);
 const job={home,stillValid:async()=>true,base:'https://test.invalid',aiId:'p_abc',agent:'PG_TEST',folder,tool:'codex',generation:'gen_1'};
 let prompts=0;
 const deny=async()=>{prompts++;return {ok:false,reason:'denied'};};
 const allow=async()=>{prompts++;return {ok:true};};
 assert.deepEqual(await ensureLocalBinding({...job,confirm:deny}),{ok:false,reason:'denied'});
 assert.equal(fs.existsSync(path.join(home,'bindings')),false);
 assert.deepEqual(await ensureLocalBinding({...job,confirm:allow}),{ok:true,existing:false});
 assert.deepEqual(await ensureLocalBinding({...job,confirm:deny}),{ok:true,existing:true});
 assert.deepEqual(await ensureLocalBinding({...job,tool:'claude',confirm:deny}),{ok:false,reason:'denied'});
 assert.deepEqual(await ensureLocalBinding({...job,base:'https://other.invalid',confirm:deny}),{ok:false,reason:'denied'});
 assert.deepEqual(await ensureLocalBinding({...job,agent:'PG_OLD',confirm:allow,stillValid:async()=>false}),{ok:false,reason:'request_expired'});
 assert.deepEqual(await ensureLocalBinding({...job,generation:'gen_2',confirm:deny}),{ok:false,reason:'denied'});
 assert.equal(prompts,6);
 console.log('local binding unit tests passed');
} finally {fs.rmSync(root,{recursive:true,force:true});}
