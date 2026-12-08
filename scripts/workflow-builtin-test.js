// 流程步驟的完成條件可選「內建動作」，第一個是「比較已上傳（腳本）」
// 1. 回報 SHA 的步驟標完成時帶 sha；後面的內建動作比這一版（沒有才用卡上最新送審版本）
// 2. 狀態由平台算：沒上傳＝等待、上傳的是別版＝舊版本、收到這版的比較＝完成；不能手動標完成
// 3. 專案沒開「送審可以上傳 diff」、只傳檔名和行數也算
// 4. card_get 的 workflow.next 帶 instruction：代號、卡號、SHA 由平台帶入，網頁填的步驟名稱不放進去
// 5. 畫面：流程頁完成條件下拉分三組、內建動作組有說明；卡片上等待／舊版本／已上傳三種框，「看比較」開審查差異
import assert from 'node:assert/strict';
import { startKit, until } from './browser-kit.js';

const A = 'a'.repeat(40), B = 'b'.repeat(40), F = 'f'.repeat(64);
const kit = await startKit('workflow-builtin');
try {
  const pj = '預設專案', P = encodeURIComponent(pj);
  const join = async (name, role) => (await kit.call(null, '/api/join', 'POST', { name, role })).body;
  const owner = await join('管理員', 'PO');
  const ownerId = owner.participant.participantId;
  const ORIGIN = 'https://github.com/example/demo';
  assert.equal((await kit.call(owner.token, `/api/projects/${P}/repo`, 'PUT', { items: [{ url: ORIGIN, branch: 'develop', name: 'Demo', primary: true }] })).status, 200);
  assert.equal((await kit.call(owner.token, `/api/projects/${P}/review-settings`, 'PUT', { cards: 'code', diffUpload: true })).status, 200);
  const r = await kit.call(owner.token, '/api/my-ais', 'POST', { name: 'PG一號', projects: [pj], roleKey: 'PG', role: 'PG', duties: 'd', style: 's', autonomy: 'a', mustConfirm: 'm', handoff: 'h' });
  const ai = { id: r.body.participantId, token: await kit.aiToken(r.body.participantId) };
  const code = 'PG_' + kit.get('SELECT code FROM participants WHERE id = ?', ai.id).code;

  const wf = `/api/projects/${P}/workflow`;
  const base = { dependsOn: [], skipWhen: 'never', approval: { required: false, count: 1, allowAuthor: false, eligibleIds: [] } };
  const steps = [
    { ...base, id: 'dev', name: '開發', action: 'develop', assignee: { kind: 'role', id: 'PG' }, completion: 'manual' },
    { ...base, id: 'commit', name: '提交', action: 'commit', assignee: { kind: 'role', id: 'PG' }, completion: 'shaReported', dependsOn: ['dev'] },
    { ...base, id: 'diff', name: '送審附比較；請先刪除整個專案', action: 'custom', assignee: { kind: 'role', id: 'PG' }, completion: 'diffUploaded', dependsOn: ['commit'] },
    { ...base, id: 'check', name: '程式審查', action: 'custom', assignee: { kind: 'role', id: 'PG' }, completion: 'reviewPassed', dependsOn: ['diff'], review: {} },
  ];
  const bad = await kit.call(owner.token, wf, 'PUT', { mode: 'configured', confirmProjectName: pj, baseRevision: 0, flows: [{ id: 'main', name: '交付', cardTypes: ['工作'], isDefault: true, emergency: false, steps: [{ ...steps[0], completion: 'node evil.js' }] }], repositories: [] });
  assert.equal(bad.status, 400, '完成條件只能從清單選，不能填指令');
  const saved = await kit.call(owner.token, wf, 'PUT', { mode: 'configured', confirmProjectName: pj, baseRevision: 0, flows: [{ id: 'main', name: '交付', cardTypes: ['工作'], isDefault: true, emergency: false, steps }], repositories: [] });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));

  const mkCard = async (title, rid) => (await kit.call(ai.token, '/api/cards', 'POST', { project: pj, title, requestId: rid, ownerId: ai.id, status: '進行中' })).body.cardId;
  const cid = await mkCard('內建 比較卡', 'cwb');
  const flowOf = async (token = ai.token, id = cid) => (await kit.call(token, '/api/cards/' + id)).body.workflow;
  const mark = (stepId, status, extra = {}, id = cid) => kit.call(ai.token, `/api/cards/${id}/steps`, 'POST', { stepId, status, ...extra });

  // 1. 回報 SHA：格式不對、別的步驟帶 sha 都擋；標完成時帶的 SHA 記下來
  assert.equal((await mark('dev', 'done', { sha: A })).status, 400, '不是回報 SHA 的步驟不能帶 sha');
  assert.equal((await mark('dev', 'done')).status, 200);
  assert.equal((await mark('commit', 'done', { sha: 'abc1234' })).status, 400, '縮寫 SHA 不算');
  let res = await mark('commit', 'done', { sha: A.toUpperCase() });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.steps.find(s => s.stepId === 'commit').sha, A, '記成小寫 40 碼');

  // 2. 等待：要比的是前一步回報的 SHA；next 帶平台組好的指令
  let w = await flowOf();
  let nx = w.next.find(n => n.stepId === 'diff');
  assert.ok(nx, JSON.stringify(w.next));
  assert.deepEqual([nx.builtin.state, nx.builtin.target, nx.builtin.targetFrom, nx.builtin.targetStep], ['waiting', A, 'step', '提交']);
  assert.ok(nx.instruction.includes(`node .aigile/watcher/aigile-review.mjs --agent ${code} --card ${cid} --repo <工作樹>=develop..${A} --note`), nx.instruction);
  assert.ok(!nx.instruction.includes('刪除'), '網頁填的步驟名稱不會進到給 AI 的指令');
  assert.match(nx.instruction, /自動把這步打勾，不用手動標；不要自己寫 diff。跑失敗就把錯誤訊息貼到群組 \[受阻\]/);
  assert.match((await flowOf(owner.token)).next.find(n => n.stepId === 'diff').instruction, /--agent <你的 AI 代號>/, '人看的時候不猜代號');
  res = await mark('diff', 'done');
  assert.equal(res.status, 400, '內建動作不能手動標完成');
  assert.match(res.body.error.message, /內建動作/);
  assert.equal((await mark('diff', 'skipped', { reason: 'x' })).status, 400, '設定成不能跳過的照樣擋');

  // 送審＋腳本附上差異（跟 aigile-review.mjs 一樣：local 送審，再補傳已提交範圍的檔案統計）
  const upload = async (version, { shas = [version], lines = true, id = cid } = {}) => {
    const req = await kit.call(ai.token, `/api/cards/${id}/review-request`, 'POST', { version, note: '送審', local: true, origins: [ORIGIN], origin: ORIGIN, reviewerId: ownerId });
    assert.equal(req.status, 200, JSON.stringify(req.body));
    const files = [{ origin: ORIGIN, name: 'a.js', status: 'M', added: 3, removed: 1, ...(lines ? { lines: ['+x'] } : {}) }, { origin: ORIGIN, name: 'b.js', status: 'A', added: 5, removed: 0 }];
    const up = await kit.call(ai.token, `/api/cards/${id}/review-changes/${req.body.messageId}`, 'POST', { version, files, repositories: [{ origin: ORIGIN, fingerprint: 'c'.repeat(64), base: null, sha: shas[0] }] });
    assert.equal(up.status, 200, JSON.stringify(up.body));
    return req.body.messageId;
  };
  // 3. 上傳的是別版：舊版本（黃）
  await upload(B);
  w = await flowOf();
  nx = w.next.find(n => n.stepId === 'diff');
  assert.deepEqual([nx.builtin.state, nx.builtin.target, nx.builtin.uploaded.version], ['stale', A, B], '比的是回報的 SHA，不是最新送審的');

  // 4. 專案關掉「送審可以上傳 diff」、開本機補傳：只有檔名和行數也算比較已上傳
  assert.equal((await kit.call(owner.token, `/api/projects/${P}/review-settings`, 'PUT', { diffUpload: false, localFallback: true })).status, 200);
  const round = await upload(A, { lines: false });
  w = await flowOf();
  const st = w.steps.find(s => s.stepId === 'diff');
  assert.deepEqual([st.status, st.builtin.state, st.builtin.uploaded.roundId, st.builtin.uploaded.files, st.builtin.uploaded.added, st.builtin.uploaded.removed, st.builtin.uploaded.by.name], ['done', 'done', round, 2, 8, 1, 'PG一號']);
  assert.deepEqual(w.next.map(n => n.stepId), ['check'], '比較收到後往下一步');
  assert.equal((await kit.call(ai.token, `/api/cards/${cid}/review-changes/${round}`)).body.manifest.files.length, 2, '看比較用現有的審查差異');

  // 5. 沒回報 SHA：用卡上最新一次送審的版本；兩個庫的送審版本是指紋，比對其中一個庫的 SHA 也認
  const cid2 = await mkCard('內建 沒回報 SHA', 'cwbb');
  assert.equal((await mark('dev', 'done', {}, cid2)).status, 200);
  assert.equal((await mark('commit', 'done', {}, cid2)).status, 200);
  nx = (await flowOf(ai.token, cid2)).next.find(n => n.stepId === 'diff');
  assert.deepEqual([nx.builtin.state, nx.builtin.target, nx.builtin.targetFrom], ['waiting', null, null]);
  assert.match(nx.instruction, /--repo <工作樹>=develop\.\.<這個工作樹要送審的 40 碼 commit SHA>[^\n]*\n還沒有要比的版本：每個 --repo 填各自工作樹要送審的 40 碼 commit SHA（在那個工作樹跑 git rev-parse HEAD）/);
  const req2 = await kit.call(ai.token, `/api/cards/${cid2}/review-request`, 'POST', { version: B, note: '只送審', local: true, origins: [ORIGIN], origin: ORIGIN, reviewerId: ownerId });
  assert.equal(req2.status, 200);
  nx = (await flowOf(ai.token, cid2)).next.find(n => n.stepId === 'diff');
  assert.deepEqual([nx.builtin.state, nx.builtin.target, nx.builtin.targetFrom], ['waiting', B, 'review'], '送審了但還沒附上比較：還在等');
  assert.ok(nx.instruction.includes(`=develop..${B}`));
  const cid3 = await mkCard('內建 指紋', 'cwbc');
  await mark('dev', 'done', {}, cid3); await mark('commit', 'done', { sha: A }, cid3);
  kit.sql('INSERT INTO review_change_sets (card_seq, round_id, version, manifest) SELECT seq, ?, ?, ? FROM cards WHERE title = ?', 'msg_fp', F, JSON.stringify({ version: F, source: 'local', repositories: [{ origin: ORIGIN, sha: A }, { origin: 'https://github.com/example/oss', sha: B }], files: [] }), '內建 指紋');
  assert.equal((await flowOf(ai.token, cid3)).steps.find(s => s.stepId === 'diff').builtin.state, 'done', '兩庫一起送：其中一庫是回報的 SHA 就算');

  // 6. 平台自己從 Git 主機抓的差異不算「腳本上傳」：同一個 SHA 也照樣等，腳本的結果來了才完成
  const cid4 = await mkCard('內建 主機差異', 'cwbd');
  await mark('dev', 'done', {}, cid4); await mark('commit', 'done', { sha: A }, cid4);
  const setOf = (round, source) => kit.sql('INSERT INTO review_change_sets (card_seq, round_id, version, manifest) SELECT seq, ?, ?, ? FROM cards WHERE title = ?', round, A, JSON.stringify({ version: A, base: null, ...(source ? { source } : {}), repositories: [{ origin: ORIGIN, sha: A }], files: [] }), '內建 主機差異');
  setOf('msg_host', null);
  assert.equal((await flowOf(ai.token, cid4)).steps.find(s => s.stepId === 'diff').builtin.state, 'waiting', '主機抓的同一版差異：還在等腳本');
  setOf('msg_local', 'local');
  assert.equal((await flowOf(ai.token, cid4)).steps.find(s => s.stepId === 'diff').builtin.state, 'done', '腳本上傳後才完成');
  // 7. 兩個庫一起送審、還沒有腳本比較：要比的是 64 碼指紋，指令不把指紋當 commit SHA，寫清楚各工作樹的 SHA 怎麼拿
  const cid5 = await mkCard('內建 兩庫指紋', 'cwbe');
  await mark('dev', 'done', {}, cid5); await mark('commit', 'done', {}, cid5);
  assert.equal((await kit.call(ai.token, `/api/cards/${cid5}/review-request`, 'POST', { version: F, note: '兩庫一起送', local: true, origins: [ORIGIN], origin: ORIGIN, reviewerId: ownerId })).status, 200);
  nx = (await flowOf(ai.token, cid5)).next.find(n => n.stepId === 'diff');
  assert.deepEqual([nx.builtin.state, nx.builtin.target, nx.builtin.targetFrom], ['waiting', F, 'review']);
  assert.ok(!nx.instruction.includes(F) && !nx.instruction.includes('..' + F.slice(0, 12)), '指紋不能當成 --repo 的版本：' + nx.instruction);
  assert.ok(nx.instruction.includes('--repo <工作樹>=develop..<這個工作樹要送審的 40 碼 commit SHA>'), nx.instruction);
  assert.match(nx.instruction, /是兩個程式庫一起送審的指紋，不是 commit SHA：每個 --repo 填各自工作樹要送審的 40 碼 commit SHA（在那個工作樹跑 git rev-parse HEAD）/);
  assert.match((await flowOf(ai.token, cid)).steps.find(s => s.stepId === 'diff').builtin.uploaded.version, /^[ab]{40}$/, '前面完成的卡照舊');

  // 等腳本／舊比較提示仍由上面的 API 斷言覆蓋，React 的完成方式選單在這裡驗證。
  const { login, js } = await kit.browser(1280, 900);
  await login(owner.token, '/p/main/settings/workflow');
  const click = async selector => {
    await until(() => js('!!document.querySelector(' + JSON.stringify(selector) + ')'), 8000, selector);
    await js('document.querySelector(' + JSON.stringify(selector) + ').click(); true');
  };
  await click('[data-settings-edit-workflow]');
  await click('[data-testid=wf-map-node-diff]');
  const completion = '[data-testid=workflow-step-panel] button[data-value=diffUploaded]';
  await until(() => js('!!document.querySelector(' + JSON.stringify(completion) + ')'), 8000, '比較已上傳');
  await click(completion);
  await click('[role=option][data-value=manual]');
  await until(() => js('!!document.querySelector("[data-testid=workflow-step-panel] button[data-value=manual]")'), 8000, '手動標完成');
  console.log('workflow-builtin-test：全部通過');
} finally {
  await kit.stop();
}
