// 只上傳比較、不送審（流程沒有審查步驟時用）
// 1. card_get 的 next：流程沒有審查步驟 → 指令是 aigile-review.mjs --upload-only；有審查步驟照舊送審
// 2. aigile-review.mjs --upload-only：照現在算比較附到卡上；不挑審查者、不發訊息、不叫醒人或 AI，不算送審或通過
// 3. 「比較已上傳」收到對應 SHA 就完成；沒有回報 SHA 時以最新上傳的版本為準，傳新版就換新版
// 4. 卡片 changeUploads、看程式變更（逐行照專案設定）；專案沒開上傳 diff 只附檔名與行數、都沒開擋下；版本或 origin 對不上擋下
// 5. MCP aigile_change_upload 帶 repos：轉接腳本算差異、版本不給 AI 填
// 6. 畫面：卡上「程式變更 · 只上傳比較，沒有送審」框，點開看得到檔案，標明沒有送審
// 本機臨時 git 庫＋本機伺服器；HOME 與 git 全域設定指到暫存目錄。用法：node scripts/upload-only-test.js
import './test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { startKit, until, findBrowser } from './browser-kit.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigile-p528-'));
const home = path.join(tmp, 'home');
fs.mkdirSync(home);
fs.writeFileSync(path.join(home, '.gitconfig'), '');
const env = { ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: home, GIT_CONFIG_GLOBAL: path.join(home, '.gitconfig'), GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid', AIGILE_MCP_NO_MAIN: '', AIGILE_DIR: '' };
const wd = path.join(tmp, 'ws'), repo = path.join(wd, 'plat'), AG = 'PG_TEST';
fs.mkdirSync(repo, { recursive: true });
const g = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', env }).trim();
const write = (name, content) => fs.writeFileSync(path.join(repo, name), content);
const ORIGIN = 'https://github.com/example/demo';
g('init', '-q', '-b', 'main'); g('remote', 'add', 'origin', ORIGIN + '.git');
write('a.js', 'one\ntwo\n'); g('add', '.'); g('commit', '-q', '-m', 'first');
write('a.js', 'one\nTWO\nthree\n'); write('b.js', 'new\n'); g('add', '.'); g('commit', '-q', '-m', 'second');
const s2 = g('rev-parse', 'HEAD');
write('c.js', 'third\n'); g('add', '.'); g('commit', '-q', '-m', 'third');
const s3 = g('rev-parse', 'HEAD');

const kit = await startKit('p528');
let bridge;
try {
  const pj = '預設專案', P = encodeURIComponent(pj);
  const owner = (await kit.call(null, '/api/join', 'POST', { name: '管理員', role: 'PO' })).body;
  assert.equal((await kit.call(owner.token, `/api/projects/${P}/repo`, 'PUT', { items: [{ url: ORIGIN, branch: 'main', name: 'Demo', primary: true }] })).status, 200);
  const settings = body => kit.call(owner.token, `/api/projects/${P}/review-settings`, 'PUT', body);
  assert.equal((await settings({ cards: 'off', diffUpload: true })).status, 200, '審查暫停（不審卡），但開上傳 diff');
  const r = await kit.call(owner.token, '/api/my-ais', 'POST', { name: 'PG一號', projects: [pj], roleKey: 'PG', role: 'PG', duties: 'd', style: 's', autonomy: 'a', mustConfirm: 'm', handoff: 'h' });
  const ai = { id: r.body.participantId, token: await kit.aiToken(r.body.participantId) };
  const code = 'PG_' + kit.get('SELECT code FROM participants WHERE id = ?', ai.id).code;

  // 流程：開發 → 提交（回報 SHA）→ 比較已上傳；沒有審查步驟
  const base = { dependsOn: [], skipWhen: 'never', approval: { required: false, count: 1, allowAuthor: false, eligibleIds: [] } };
  const steps = [
    { ...base, id: 'dev', name: '開發', action: 'develop', assignee: { kind: 'role', id: 'PG' }, completion: 'manual' },
    { ...base, id: 'commit', name: '提交', action: 'custom', assignee: { kind: 'role', id: 'PG' }, completion: 'shaReported', dependsOn: ['dev'] },
    { ...base, id: 'diff', name: '比較', action: 'custom', assignee: { kind: 'role', id: 'PG' }, completion: 'diffUploaded', dependsOn: ['commit'] },
  ];
  const saved = await kit.call(owner.token, `/api/projects/${P}/workflow`, 'PUT', { mode: 'configured', baseRevision: 0, flows: [{ id: 'main', name: '交付', cardTypes: ['工作'], isDefault: true, emergency: false, steps }], repositories: [] });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const mkCard = async (title, rid) => (await kit.call(ai.token, '/api/cards', 'POST', { project: pj, title, requestId: rid, ownerId: ai.id, status: '進行中' })).body.cardId;
  const mark = (id, stepId, extra = {}) => kit.call(ai.token, `/api/cards/${id}/steps`, 'POST', { stepId, status: 'done', ...extra });
  const flowOf = async id => (await kit.call(ai.token, '/api/cards/' + id)).body.workflow;
  const cid = await mkCard('528 只上傳', 'c528');
  assert.equal((await mark(cid, 'dev')).status, 200);
  { const x = await mark(cid, "commit"); assert.equal(x.status, 200, JSON.stringify(x.body)); }

  // 1. 沒有審查步驟：指令用 --upload-only
  let nx = (await flowOf(cid)).next.find(n => n.stepId === 'diff');
  assert.ok(nx.instruction.includes(`node .aigile/watcher/aigile-review.mjs --agent ${code} --card ${cid} --upload-only --repo <工作樹>=main..`), nx.instruction);
  assert.match(nx.instruction, /只上傳、不送審、不叫醒任何人/);

  const count = () => ({ msgs: kit.get('SELECT COUNT(*) AS n FROM messages').n, notifs: kit.get('SELECT COUNT(*) AS n FROM notifications').n, reviews: kit.get('SELECT COUNT(*) AS n FROM card_reviews').n });
  const before = count();

  // 工作區：.aigile/watcher 放兩支腳本，.aigile/<代號>/ 放 Token 與 watcher.env（跟接入檢查一樣）
  fs.mkdirSync(path.join(wd, '.aigile', 'watcher'), { recursive: true }); fs.mkdirSync(path.join(wd, '.aigile', AG));
  for (const f of ['aigile-mcp.mjs', 'aigile-review.mjs']) fs.copyFileSync(new URL('../public/' + f, import.meta.url), path.join(wd, '.aigile', 'watcher', f));
  fs.writeFileSync(path.join(wd, '.aigile', AG, '.token'), ai.token + '\n');
  fs.writeFileSync(path.join(wd, '.aigile', AG, 'watcher.env'), `AIGILE_BASE=${kit.BASE}\nAIGILE_ME=${ai.id}\n`);
  const run = args => new Promise(resolve => {
    const p = spawn(process.execPath, [path.join(wd, '.aigile', 'watcher', 'aigile-review.mjs'), '--agent', AG, ...args], { cwd: wd, env });
    let out = '', err = '';
    p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { err += d; });
    p.on('close', c => resolve({ code: c, out, err, json: (() => { try { return JSON.parse(out); } catch { return null; } })() }));
  });

  // 2. 腳本只上傳：--note 選填；帶 --reviewer／--test 擋下
  let res = await run(['--card', cid, '--upload-only', '--repo', `plat=${s2}`, '--reviewer', owner.participant.participantId]);
  assert.ok(res.code !== 0 && /不送審，不能帶 --reviewer/.test(res.err), res.err);
  res = await run(['--card', cid, '--upload-only', '--repo', `plat=${s2}`]);
  assert.equal(res.code, 0, res.err + res.out);
  assert.deepEqual([res.json.version, res.json.uploaded, res.json.files, res.json.added, res.json.removed], [s2, '已附上差異（只上傳、沒有送審）', 2, 3, 1], res.out);
  assert.deepEqual(count(), before, '沒有發訊息、沒有通知、沒有送審紀錄');
  let card = (await kit.call(owner.token, '/api/cards/' + cid)).body;
  assert.equal(card.review, undefined, '審查暫停的專案，卡上不會多出送審');
  assert.equal(card.changeUploads.length, 1);
  const up1 = card.changeUploads[0];
  assert.deepEqual([up1.version, up1.files, up1.added, up1.removed, up1.by.name, up1.repositories], [s2, 2, 3, 1, 'PG一號', 1]);
  assert.match(up1.roundId, /^up_/);
  assert.ok(card.log.some(l => /PG一號 上傳比較 [0-9a-f]{7}（2 檔 \+3／−1，只上傳、沒有送審）/.test(l.text)), '卡片紀錄留一筆');
  const man = (await kit.call(owner.token, `/api/cards/${cid}/review-changes/${up1.roundId}`)).body.manifest;
  assert.ok(man.files.find(f => f.name === 'a.js')?.lines?.includes('+TWO'), '逐行看得到');

  // 3. 「比較已上傳」：沒有回報 SHA → 以最新上傳的版本為準
  let st = (await flowOf(cid)).steps.find(s => s.stepId === 'diff');
  assert.deepEqual([st.status, st.builtin.state, st.builtin.target, st.builtin.targetFrom, st.builtin.uploaded.by.name], ['done', 'done', s2, 'upload', 'PG一號']);

  // 5. MCP aigile_change_upload：傳新版就換新版
  bridge = spawn(process.execPath, [path.join(wd, '.aigile', 'watcher', 'aigile-mcp.mjs'), '--agent', AG], { cwd: wd, env });
  let out = '', err = '', rid = 0;
  bridge.stdout.on('data', d => { out += d; }); bridge.stderr.on('data', d => { err += d; });
  const rpc = async (method, params) => {
    const id = ++rid;
    bridge.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    for (const end = Date.now() + 20000; ;) {
      const hit = out.split('\n').slice(0, -1).filter(Boolean).map(l => JSON.parse(l)).find(l => l.id === id);
      if (hit) return hit;
      if (Date.now() > end) throw new Error(`轉接腳本沒回第 ${id} 則：${err}`);
      await new Promise(ok => setTimeout(ok, 30));
    }
  };
  await rpc('initialize', { protocolVersion: '2025-06-18' });
  assert.ok((await rpc('tools/list', {})).result.tools.some(t => t.name === 'aigile_change_upload'), 'MCP 有這個工具');
  let m = await rpc('tools/call', { name: 'aigile_change_upload', arguments: { cardId: cid } });
  assert.ok(m.result?.isError && /要帶 repos/.test(m.result.content[0].text), JSON.stringify(m));
  m = await rpc('tools/call', { name: 'aigile_change_upload', arguments: { cardId: cid, note: 'MCP 上傳', repos: [{ worktree: 'plat', sha: s3 }] } });
  const mres = JSON.parse(m.result.content[0].text);
  assert.deepEqual([mres.version, mres.uploaded, mres.files], [s3, '已附上差異（只上傳、沒有送審）', 1], JSON.stringify(m));
  st = (await flowOf(cid)).steps.find(s => s.stepId === 'diff');
  assert.deepEqual([st.builtin.state, st.builtin.target, st.builtin.uploaded.version], ['done', s3, s3], '傳新版就換新版');
  card = (await kit.call(owner.token, '/api/cards/' + cid)).body;
  assert.deepEqual(card.changeUploads.map(u => [u.version, u.note || '']), [[s3, 'MCP 上傳'], [s2, '']], '新的在前');
  assert.deepEqual(count(), before, 'MCP 也沒有發訊息、通知、送審');

  // 回報 SHA 優先：提交步驟回報 s2 → 比 s2（有上傳過，照樣完成）
  const cid2 = await mkCard('528 回報 SHA', 'c528b');
  await mark(cid2, 'dev'); await mark(cid2, 'commit', { sha: s2 });
  res = await run(['--card', cid2, '--upload-only', '--repo', `plat=${s3}`, '--note', '傳錯版']);
  st = (await flowOf(cid2)).steps.find(s => s.stepId === 'diff');
  assert.deepEqual([st.builtin.state, st.builtin.target, st.builtin.targetFrom], ['stale', s2, 'step'], '版本對不上不算完成');
  res = await run(['--card', cid2, '--upload-only', '--repo', `plat=${s2}`]);
  assert.equal((await flowOf(cid2)).steps.find(s => s.stepId === 'diff').builtin.state, 'done');

  // 4. API 直接打：兩段、版本與 origin 核對、專案開關
  const U = `/api/cards/${cid}/change-upload`;
  const head = { version: s2, origins: [ORIGIN] };
  const files = [{ origin: ORIGIN, name: 'a.js', status: 'M', added: 1, removed: 0, lines: ['+x'] }];
  const reposOk = [{ origin: ORIGIN, fingerprint: 'c'.repeat(64), base: null, sha: s2 }];
  let a = await kit.call(ai.token, U, 'POST', head);
  assert.deepEqual([a.status, a.body.mode], [200, 'content'], '第一段只問能附什麼');
  assert.equal(kit.get("SELECT COUNT(*) AS n FROM review_change_sets WHERE round_id LIKE 'up%'").n, 4, '第一段不存');
  a = await kit.call(ai.token, U, 'POST', { ...head, files, repositories: [{ ...reposOk[0], sha: s3 }] });
  assert.equal(a.status, 400, '版本跟範圍對不上擋下');
  a = await kit.call(ai.token, U, 'POST', { version: s2, origins: ['https://github.com/other/repo'] });
  assert.equal(a.status, 400, 'origin 不在專案設定擋下');
  a = await kit.call(ai.token, U, 'POST', { version: 'xyz' , origins: [ORIGIN] });
  assert.equal(a.status, 400, 'version 格式');
  assert.equal((await settings({ diffUpload: false, localFallback: true })).status, 200);
  a = await kit.call(ai.token, U, 'POST', head);
  assert.equal(a.body.mode, 'summary', '沒開上傳 diff、開本機補傳：只附檔名與行數');
  a = await kit.call(ai.token, U, 'POST', { ...head, files, repositories: reposOk });
  assert.equal(a.status, 400, 'summary 不收逐行內容');
  res = await run(['--card', cid, '--upload-only', '--repo', `plat=${s2}`]);
  assert.equal(res.json?.uploaded, '已附上檔名與行數（只上傳、沒有送審）', res.err + res.out);
  const sumMan = (await kit.call(owner.token, `/api/cards/${cid}/review-changes/${(await kit.call(owner.token, '/api/cards/' + cid)).body.changeUploads[0].roundId}`)).body.manifest;
  assert.ok(sumMan.files.length === 2 && sumMan.files.every(f => !f.lines), '只有檔名與行數');
  assert.equal((await settings({ diffUpload: false, localFallback: false })).status, 200);
  a = await kit.call(ai.token, U, 'POST', head);
  assert.deepEqual([a.status, a.body.error?.code], [403, 'DIFF_UPLOAD_OFF']);
  res = await run(['--card', cid, '--upload-only', '--repo', `plat=${s2}`]);
  assert.ok(res.code !== 0 && /上傳比較失敗：.*沒有開「送審可以上傳 diff」/.test(res.err), res.err);
  assert.deepEqual(count(), before, '全程沒有發訊息、通知、送審');
  assert.equal((await settings({ diffUpload: true })).status, 200);

  // 6. 畫面
  if (findBrowser()) {
    const { login, js } = await kit.browser(1280, 900);
    await login(owner.token, '/p/main/work');
    await until(() => js(`!!document.querySelector('[data-card="${cid}"]')`), 15000, '工作頁卡片');
    await js(`document.querySelector('[data-card="${cid}"]').click(); true`);
    await until(() => js("!!document.querySelector('#card-drawer [data-change-uploads]')"), 8000, '只上傳比較框');
    const box = await js("document.querySelector('#card-drawer [data-change-uploads]').innerText");
    assert.match(box, /程式變更/);
    assert.match(box, /只上傳比較，沒有送審/);
    assert.match(box, new RegExp(s2.slice(0, 7) + ' · 2 檔 \\+3／−1 · PG一號'), box);
    assert.match(box, /之前還有 2 版/);
    await js("document.querySelector('#card-drawer [data-change-uploads] .change-link').click(); true");
    await until(() => js("!!document.querySelector('.change-modal [data-change-upload]')"), 8000, '程式變更視窗');
    assert.match(await js("document.querySelector('.change-modal [data-change-upload]').innerText"), /只上傳比較（沒有送審） · [0-9a-f]{7} · PG一號/);
    await until(() => js("document.querySelector('.change-modal').innerText.includes('a.js')"), 8000, '看得到檔案');
    await js("document.querySelector('.change-modal .ui-sel-btn').click(); true");
    await until(() => js("document.querySelectorAll('.ui-sel-menu [role=option]').length === 3"), 8000, '三次上傳都列在下拉');
    const opts = await js("[...document.querySelectorAll('.ui-sel-menu [role=option] .ui-sel-opt-t')].map(o => o.textContent)");
    await js("document.querySelector('.change-modal .ui-sel-btn').click(); true");
    assert.deepEqual(opts.map(t => /^只上傳比較 #([1-3]) · [0-9a-f]{7} · \S/.exec(t)?.[1]), ['1', '2', '3'], '同分鐘的上傳可依序號區別：' + opts.join('／'));
    assert.equal(opts.filter(t => t.endsWith(' · 只有檔名')).length, 1, '只有檔名的那版標出來：' + opts.join('／'));
    const notes = await js("document.querySelector('.change-modal').innerText");
    assert.match(notes, /請在上傳的電腦查看內容/);
    assert.match(notes, /差異由上傳的電腦用腳本從已提交的版本算好附上/);
    assert.ok(!/送審電腦/.test(notes), '只上傳的版本不寫送審電腦');
    assert.equal(await js("[...document.querySelectorAll('.change-modal small')].filter(s => s.textContent === '·').length"), 0, '根目錄的檔案不顯示「·」');
    // 給 UX 的截圖（PLAT528_SHOTS=資料夾 才拍）：抽屜 1280／375、程式變更視窗下拉展開、送審與只上傳並列
    const SHOTS = process.env.PLAT528_SHOTS;
    if (SHOTS) {
      fs.mkdirSync(SHOTS, { recursive: true });
      const snap = async (cdp, name) => { const { result } = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(result.data, 'base64')); };
      // 第 4 張用的卡：先送審（附比較），再只上傳一版
      const cid4 = await mkCard('528 送審＋只上傳', 'c528d');
      const rq = await kit.call(ai.token, `/api/cards/${cid4}/review-request`, 'POST', { version: s2, note: '送審', local: true, origins: [ORIGIN], origin: ORIGIN, reviewerId: owner.participant.participantId });
      assert.equal(rq.status, 200, JSON.stringify(rq.body));
      assert.equal((await kit.call(ai.token, `/api/cards/${cid4}/review-changes/${rq.body.messageId}`, 'POST', { version: s2, files: [{ origin: ORIGIN, name: 'a.js', status: 'M', added: 2, removed: 1, lines: ['-two', '+TWO', '+three'] }], repositories: [{ origin: ORIGIN, fingerprint: 'c'.repeat(64), base: null, sha: s2 }] })).status, 200);
      assert.equal((await run(['--card', cid4, '--upload-only', '--repo', `plat=${s3}`, '--note', '送審後又改了一版'])).code, 0);
      const open = async (w, h, id) => {
        const b = await kit.browser(w, h);
        await b.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
        await b.login(owner.token, '/p/main/work');
        await until(() => b.js(`!!document.querySelector('[data-card="${id}"]')`), 15000, '工作頁卡片');
        await b.js(`document.querySelector('[data-card="${id}"]').click(); true`);
        await until(() => b.js("!!document.querySelector('#card-drawer [data-change-uploads]')"), 8000, '只上傳比較框');
        await b.js("document.querySelector('#card-drawer [data-flow]').scrollIntoView({ block: 'start' }); true");
        await new Promise(ok => setTimeout(ok, 400));
        return b;
      };
      const openModal = async b => {
        await b.js("document.querySelector('#card-drawer [data-change-uploads] .change-link').click(); true");
        await until(() => b.js("!!document.querySelector('.change-modal [data-change-upload]') && /\.js/.test(document.querySelector('.change-modal').innerText)"), 8000, '程式變更視窗');
        await until(() => b.js("(() => { const x = document.querySelector('.change-modal .ui-sel-hit, .change-modal .ui-sel-btn'); if (!x) return false; x.click(); return true; })()"), 8000, '下拉按鈕');
        await until(() => b.js("!!document.querySelector('.ui-sel-menu [role=option]')"), 8000, '下拉展開');
        await new Promise(ok => setTimeout(ok, 300));
      };
      let b = await open(1280, 900, cid); await snap(b.cdp, '1-抽屜-1280');
      await openModal(b); await snap(b.cdp, '3-程式變更視窗-1280');
      b = await open(375, 812, cid); await snap(b.cdp, '2-抽屜-375');
      b = await open(1280, 900, cid4); await openModal(b); await snap(b.cdp, '4-送審與只上傳並列-1280');
      console.log('截圖存在 ' + SHOTS);
    }
  } else console.log('（找不到 Chrome／Edge，略過畫面）');

  console.log('upload-only-test：全部通過');
} finally {
  bridge?.kill();
  await kit.stop();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
}
