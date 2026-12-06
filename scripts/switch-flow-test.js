// 原流程刪掉的卡：跳步照卡片鎖的那一版、可直接結案、可換成任何一條現有流程（同名步驟帶過去）
// SWITCH_FLOW_SHOTS=<資料夾> 存 1280 截圖；SWITCH_FLOW_BEFORE=1 只截改前畫面
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startKit, until, findBrowser, sleep } from './browser-kit.js';

const kit = await startKit('switch-flow');
try {
  const ok = (r, m = '') => { assert.ok(r.status < 300, m + ' ' + r.status + JSON.stringify(r.body)); return r.body; };
  const code = (r, status, m = '') => { assert.equal(r.status, status, m + ' ' + JSON.stringify(r.body)); return r.body; };
  const join = async (name, role) => { const r = ok(await kit.call(null, '/api/join', 'POST', { name, role })); return { token: r.token, id: r.participant.participantId }; };
  const lead = await join('昱志', 'PO');
  const project = ok(await kit.call(lead.token, '/api/projects')).items[0];
  const pj = project.id, P = encodeURIComponent(pj), wf = `/api/projects/${P}/workflow`;
  const boardPath = `/p/${encodeURIComponent(project.slug || pj)}/work`;
  const base = { action: 'custom', scope: 'card', version: 2, skipWhen: 'never', assignee: { kind: 'person', id: lead.id }, approval: { required: false, count: 1, allowAuthor: false, eligibleIds: [] } };
  const steps = (p, names) => names.map((name, i) => ({ ...base, id: p + i, name, dependsOn: i ? [p + (i - 1)] : [] }));
  const flow = (id, name, st, isDefault = true) => ({ id, name, cardTypes: [], isDefault, emergency: false, steps: st });
  const put = async flows => ok(await kit.call(lead.token, wf, 'PUT', { mode: 'configured', baseRevision: ok(await kit.call(lead.token, wf)).revision, repositories: [], flows }));
  ok(await kit.call(lead.token, `/api/projects/${P}/flow-v2`, 'PUT', { on: true }));
  await put([flow('old', '舊的流程', steps('a', ['PO確認', '開發', '自測', '上線']))]);
  const get = async id => ok(await kit.call(lead.token, '/api/cards/' + id));
  const mk = async (title, n) => {
    const id = ok(await kit.call(lead.token, '/api/cards', 'POST', { project: pj, type: '工作', title, requestId: 'p621-' + n, ownerId: lead.id, status: '進行中' })).cardId;
    await get(id);
    ok(await kit.call(lead.token, `/api/cards/${id}/steps`, 'POST', { stepId: 'a0', status: 'done' }));
    return id;
  };
  const one = await mk('看板上的回報數字', 1), two = await mk('提交改在平台問', 2);
  // 原流程整條拿掉，換成兩條新的
  await put([flow('full', '完整流程', steps('b', ['PO確認', '設計', '開發', '上線'])), flow('quick', '快速流程', steps('q', ['開發', '上線']), false)]);

  const browser = findBrowser() ? await kit.browser(1280, 900) : null;
  const SHOTS = process.env.SWITCH_FLOW_SHOTS, BEFORE = !!process.env.SWITCH_FLOW_BEFORE;
  let ui = null;
  if (browser) {
    const { js, cdp, login } = browser;
    const has = sel => js(`!!document.querySelector(${JSON.stringify(sel)})`), text = sel => js(`document.querySelector(${JSON.stringify(sel)})?.innerText || ''`);
    const click = sel => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) throw new Error('沒有 ' + ${JSON.stringify(sel)}); el.click(); return true; })()`);
    const shot = async name => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await sleep(500); const s = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(s.result.data, 'base64')); };
    const open = async id => { await login(lead.token, boardPath); await until(() => has(`[data-card="${id}"]`), 15000, '卡 ' + id); await click(`[data-card="${id}"]`); await until(() => has('#card-drawer [data-flow]'), 15000, '流程框'); };
    const edit = async () => { await click('#card-drawer [data-act="edit"]'); await until(() => has('#card-edit select[name="flowStepId"]'), 8000, '編輯'); await sleep(600); await js(`(() => { const s = document.querySelector('#card-edit select[name="flowStepId"]'); s.scrollIntoView({ block: 'center' }); (s.closest('label').querySelector('.ui-sel-btn, button[aria-haspopup]'))?.click(); })()`); };
    ui = { js, has, text, click, shot, open, edit };
  }
  if (BEFORE) {
    await ui.open(one); await ui.edit(); await ui.shot('改前-1-流程走到只剩目前-1280');
    await ui.open(one); await ui.click('#card-drawer [data-act="flow-switch"]'); await sleep(800); await ui.shot('改前-2-換到新版跳錯-1280');
    console.log('改前截圖完成');
  } else {
    let c = await get(one);
    assert.equal(c.workflow.flowV2.gone, true, '原流程不在清單');
    assert.deepEqual(c.workflow.flowV2.jumpSteps.map(s => s.name), ['PO確認', '開發', '自測', '上線'], '照鎖的那一版');

    if (ui) {
      await ui.open(one);
      assert.match(await ui.text('#card-drawer [data-flow-newer]'), /原本的流程已刪除[\s\S]*換流程/);
      await ui.edit();
      const opts = await ui.js(`[...document.querySelectorAll('#card-edit select[name="flowStepId"] option')].map(o => o.textContent)`);
      assert.equal(opts.length, 5, JSON.stringify(opts)); assert.match(opts.at(-1), /^結案/);
      await ui.shot('改後-1-流程走到可選-1280');
      await ui.open(one); await ui.click('#card-drawer [data-act="flow-switch"]'); await until(() => ui.has('#flow-switch-form'), 8000, '換流程框');
      await ui.js(`(() => { const s = document.querySelector('#flow-switch-form select[name=from]'); s.value = 'b2'; s.dispatchEvent(new Event('change')); })()`);
      assert.match(await ui.text('[data-switch-ok]'), /完整流程[\s\S]*開發/);
      await ui.shot('改後-2-換流程-1280');
      await ui.click('[data-switch-ok]');
      await until(async () => (await get(one)).workflow.flowId === 'full', 8000, '換好');
    } else ok(await kit.call(lead.token, `/api/cards/${one}/flow-version`, 'POST', { revision: ok(await kit.call(lead.token, wf)).revision, flowId: 'full', fromStepId: 'b2' }));

    c = await get(one);
    assert.equal(c.flow.stepId, 'b1', '新版新增的設計步驟要先完成，不跳過直接到開發');
    assert.equal(c.workflow.steps.find(s => s.stepId === 'b0').status, 'done', '同名步驟帶過去');
    assert.equal(c.workflow.steps.find(s => s.stepId === 'b1').status, 'ready', '新增步驟等待處理');
    assert.equal(c.workflow.flowV2.newer, undefined);
    assert.match(c.log.map(l => l.text).join(' '), /換流程「舊的流程」→「完整流程」/);
    ok(await kit.call(lead.token, `/api/cards/${one}/steps`, 'POST', { stepId: 'b1', status: 'done' }));
    c = await get(one);
    assert.equal(c.flow.stepId, 'b2', '完成新增步驟後進入所選的開發');
    ok(await kit.call(lead.token, `/api/cards/${one}/steps`, 'POST', { stepId: 'b2', status: 'done' }));
    c = await get(one);
    assert.equal(c.flow.stepId, 'b3', '完成開發後繼續上線步驟');

    const rev = ok(await kit.call(lead.token, wf)).revision;
    code(await kit.call(lead.token, `/api/cards/${two}/flow-version`, 'POST', { revision: rev, flowId: 'old' }), 400, '刪掉的不能選');
    // 換成類型沒對到的那條：照它走，不會一直顯示有新版
    ok(await kit.call(lead.token, `/api/cards/${one}/flow-version`, 'POST', { revision: rev, flowId: 'quick', fromStepId: 'q0' }));
    c = await get(one);
    assert.equal(c.workflow.steps.find(s => s.stepId === 'q0').status, 'done', '已完成的同名開發步驟保留');
    assert.equal(c.flow.stepId, 'q1', '保留完成後繼續快速流程的上線步驟');
    assert.equal(c.workflow.flowV2.newer, undefined);

    // 直接結案
    code(await kit.call(lead.token, `/api/cards/${two}/flow-jump`, 'POST', { stepId: '__close__' }), 400, '要原因');
    code(await kit.call(lead.token, `/api/cards/${two}/flow-jump`, 'POST', { stepId: '__close__', reason: 'x', result: 'other' }), 400, '結果只能兩種');
    ok(await kit.call(lead.token, `/api/cards/${two}/flow-jump`, 'POST', { stepId: '__close__', reason: '已經在別張做完', result: 'dropped' }));
    c = await get(two);
    assert.equal(c.status, '已完成', JSON.stringify(c.flow));
    assert.equal(c.workflow.steps.find(s => s.stepId === 'a1').status, 'skipped');
    assert.equal(c.workflow.flowV2.closedByHand.result, 'dropped'); assert.ok(c.workflow.flowV2.closedByHand.reason); // 人工結案看得出誰、原因、結果
    code(await kit.call(lead.token, `/api/cards/${two}/flow-jump`, 'POST', { stepId: '__close__', reason: 'x' }), 409, '結過了');
    console.log('switch-flow-test：全部通過');
  }
} finally { await kit.stop(); }
