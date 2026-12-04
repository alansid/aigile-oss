import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { findBrowser, startKit, until } from './browser-kit.js';

const kit = await startKit('manual-status');
try {
  const ok = r => {
    assert.ok(r.status < 300, r.status + JSON.stringify(r.body));
    return r.body;
  };
  const lead = ok(await kit.call(null, '/api/join', 'POST', { name: '周小梅', role: 'PO' }));
  const project = ok(await kit.call(lead.token, '/api/projects')).items[0];
  const pj = project.id;
  const wf = '/api/projects/' + encodeURIComponent(pj) + '/workflow';
  const ai = async (name, role) => {
    const user = ok(await kit.call(lead.token, '/api/my-ais', 'POST', { name, projects: [pj], roleKey: role, role,
      duties: '測試', style: '簡潔', autonomy: '自主', mustConfirm: '上線', handoff: '交接' }));
    return { id: user.participantId, token: await kit.aiToken(user.participantId) };
  };
  const pg = await ai('RVVW', 'PG');
  const qa = await ai('另一位AI', 'QA');
  const base = { scope: 'card', version: 2, action: 'custom', skipWhen: 'never',
    approval: { required: false, count: 1, allowAuthor: false, eligibleIds: [] } };
  const step = (id, name, dependsOn, owner) => ({ ...base, id, name, dependsOn, assignee: { kind: 'person', id: owner } });
  const steps = [step('spec', '確認規格', [], lead.participant.participantId), step('code', '開發', ['spec'], pg.id),
    step('verify', '驗收', ['code'], lead.participant.participantId)];
  const flows = [
    { id: 'dev', name: '開發流程', cardTypes: ['工作'], isDefault: true, emergency: false, steps },
    { id: 'ship', name: '部屬流程', cardTypes: [], isDefault: false, emergency: false, steps },
  ];
  const config = async typeDefaults => ok(await kit.call(lead.token, wf, 'PUT', {
    baseRevision: ok(await kit.call(lead.token, wf)).revision, mode: 'configured', repositories: [], flows, ...(typeDefaults && { typeDefaults }),
  }));
  ok(await kit.call(lead.token, wf.replace('/workflow', '/flow-v2'), 'PUT', { on: true }));
  await config();
  let serial = 0;
  const mk = async (title, extra = {}) => ok(await kit.call(lead.token, '/api/cards', 'POST', {
    project: pj, title, type: '工作', requestId: 'p665-' + (++serial), ...extra,
  })).cardId;
  const get = async id => ok(await kit.call(lead.token, '/api/cards/' + id));
  const set = async (token, id, status, statusReason) => kit.call(token, '/api/cards/' + id, 'PATCH', { status, version: (await get(id)).version, statusReason });
  const old = await mk('結案後可以回到未完成的步驟');
  ok(await kit.call(lead.token, '/api/cards/' + old + '/steps', 'POST', { stepId: 'spec', status: 'done' }));
  const route = '/p/' + encodeURIComponent(project.slug || pj);
  const shots = process.env.MANUAL_STATUS_SHOTS;
  let browser;
  async function capture(name) {
    if (!shots || !browser) return;
    fs.mkdirSync(shots, { recursive: true });
    const image = await browser.cdp('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from(image.result.data, 'base64'));
  }
  const query = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
  const find = selector => browser.js('!!' + query(selector));
  const click = selector => browser.js(query(selector) + '.click()');

  async function openCard(id) {
    await browser.login(lead.token, route + '/work');
    const selector = JSON.stringify('[data-card="' + id + '"]');
    await until(() => browser.js('!!document.querySelector(' + selector + ')'), 15000, 'card ' + id);
    await browser.js('document.querySelector(' + selector + ').click()');
    await until(() => browser.js('!!document.querySelector("#card-drawer [data-flow]")'), 15000, 'workflow drawer');
  }
  if (shots && findBrowser()) {
    browser = await kit.browser(1280, 900);
    await browser.cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  }
  if (process.env.MANUAL_STATUS_BEFORE) {
    if (!browser) throw Error('Browser required for before screenshot');
    await openCard(old);
    await capture('manual-status-改前-1280');
  } else {
    if (browser) {
      await config({ 工作: 'dev', 阻塞: null });
      await browser.login(lead.token, route + '/work');
      const newCard = '#card-new, [data-tb-card-new]';
      await until(() => find(newCard), 15000, 'new card button');
      await click(newCard);
      const flowChoice = '[data-nc-flow] select';
      await until(() => browser.js(query(flowChoice) + '?.value === "dev"'), 10000, 'default workflow on new card');
      assert.deepEqual(await browser.js('[...' + query(flowChoice) + '.options].filter(o => o.value).map(o => o.textContent)'),
        ['開發流程', '部屬流程', '不走流程']);
      await click('[data-nc-flow] .ui-sel-btn');
      await until(() => find('.ui-sel-menu:not([hidden]) .ui-sel-opt'), 5000, 'workflow choices are visible');
      await capture('manual-status-新增卡片流程選擇-1280');

      await browser.login(lead.token, route + '/settings/workflow');
      await until(() => find('[data-settings-edit-workflow]'), 15000, 'edit project workflow');
      await click('[data-settings-edit-workflow]');
      await until(() => find('[data-flow-more]'), 15000, 'project workflow dropdown');
      await click('[data-flow-more]');
      const table = '.workflow-type-defaults';
      await until(() => browser.js('!!' + query(table) + '?.getClientRects().length'), 10000, 'project workflow defaults');
      assert.deepEqual(await browser.js('[...' + query(table) + '.querySelectorAll("select")].map(s => s.selectedOptions[0].textContent)'),
        ['開發流程', '不走流程']);
      await browser.js(query(table) + '.scrollIntoView({block:"center"})');
      await capture('manual-status-專案流程預設表-1280');

      await openCard(old);
      await click('#card-drawer .st-menu summary');
      await click('#card-drawer [data-act=managed-status][data-st="已完成"]');
      const reason = '#card-status-form textarea[name=reason]';
      const confirm = 'button[form=card-status-form]';
      await until(() => find(reason), 5000, 'manual close dialog');
      const details = await browser.js(query('#card-status-form p') + '.innerText');
      assert.match(details, /目前步驟.*開發/);
      assert.match(details, /結案時略過.*驗收/);
      assert.equal(await browser.js(query(reason) + '.required'), true);
      assert.equal(await browser.js(query(confirm) + '.disabled'), true);
      await capture('manual-status-人工結案確認窗-1280');
      await browser.js('(() => { const note = ' + query(reason) + '; note.value = "已由另一張卡交付"; note.dispatchEvent(new Event("input", { bubbles: true })); })()');
      assert.equal(await browser.js(query(confirm) + '.disabled'), false);
      await click('#modal-root [data-close]');
      assert.ok((await get(old)).status !== '已完成', 'cancel leaves the card open');
    }
    await config({ 工作: null });
    assert.equal((await get(old)).workflow.flowId, 'dev', 'default changes apply only to new cards');
    const manual = await mk('文件補充用工作卡', { ownerId: pg.id });
    const explicit = await mk('指定部屬流程', { flowId: 'ship' });
    assert.equal((await get(manual)).workflow.manual, true);
    assert.equal((await get(explicit)).workflow.flowId, 'ship');
    assert.equal((await set(qa.token, manual, '進行中')).status, 403);
    ok(await set(pg.token, manual, '進行中', '開始整理文件'));
    assert.equal((await get(manual)).status, '進行中');
    const blocked = await set(pg.token, explicit, '受阻');
    assert.equal(blocked.body.error.code, 'FLOW_OWNS_STATUS');
    assert.equal((await set(lead.token, old, '已完成')).status, 400);
    ok(await set(lead.token, old, '已完成', '改由另一張卡交付'));
    let card = await get(old);
    assert.equal(card.status, '已完成');
    assert.equal(card.workflow.flowV2.closedByHand.reason, '改由另一張卡交付');
    assert.deepEqual(card.workflow.steps.map(step => step.status), ['done', 'skipped', 'skipped']);
    if (browser) {
      await openCard(manual);
      assert.equal(await browser.js('!!document.querySelector("#card-drawer [data-act=flow-switch]")'), true);
      await capture('manual-status-不走流程-1280');
      await openCard(old);
      assert.match(await browser.js('document.querySelector("#card-drawer [data-flow-hand-closed]")?.textContent'), /周小梅/);
      await capture('manual-status-人工結案-1280');
    }
    ok(await set(lead.token, old, '進行中', '恢復原本的任務'));
    card = await get(old);
    assert.equal(card.status, '進行中');
    assert.equal(card.workflow.flowV2.closedByHand, undefined);
    assert.equal(card.workflow.flowV2.state.kind, 'manualWaiting');
    assert.equal(card.workflow.flowV2.state.stepId, 'code');
    assert.deepEqual(card.workflow.steps.map(step => step.status), ['done', 'ready', 'pending']);
    assert.equal(kit.get("SELECT count(*) AS n FROM messages WHERE request_id LIKE 'flow_manual_wake_%'").n, 0);
    if (browser) {
      await openCard(old);
      await until(() => browser.js('!!document.querySelector("#card-drawer [data-act=flow-wake]")'), 8000, 'manual wake button');
      await capture('manual-status-重開待通知-1280');
    }
    ok(await kit.call(lead.token, '/api/cards/' + old + '/flow-wake', 'POST', {}));
    assert.equal(kit.get("SELECT count(*) AS n FROM messages WHERE request_id LIKE 'flow_manual_wake_%'").n, 1);
    assert.equal((await kit.call(lead.token, '/api/cards/' + old + '/flow-wake', 'POST', {})).status, 409);
    if (browser) {
      await browser.login(lead.token, '/p/' + encodeURIComponent(project.slug || pj) + '/work');
      await until(() => browser.js('!!document.querySelector("[data-view=B]")'), 10000, 'board switch');
      await browser.js('document.querySelector("[data-view=B]").click()');
      for (const id of [manual, old]) {
        const selector = JSON.stringify('[data-board-status-check="' + id + '"]');
        await until(() => browser.js('!!document.querySelector(' + selector + ')'), 10000, 'board checkbox ' + id);
        await browser.js('document.querySelector(' + selector + ').click()');
      }
      assert.match(await browser.js('document.querySelector(".card-status-batch")?.textContent'), /已選 2 張/);
      await capture('manual-status-看板批次-1280');
      await browser.js('document.querySelector("[data-board-status-clear]").click()');
    }
    const current = await get(manual);
    const revision = ok(await kit.call(lead.token, wf)).revision;
    ok(await kit.call(lead.token, '/api/cards/' + manual + '/flow-version', 'POST', { revision, flowId: 'dev', fromStepId: 'spec' }));
    assert.equal((await get(manual)).workflow.flowId, 'dev');
    const another = await get(explicit);
    const results = ok(await kit.call(lead.token, '/api/cards/batch-status', 'POST', {
      cards: [{ id: manual, version: current.version }, { id: explicit, version: another.version }],
      status: '已完成', statusReason: '整批結案',
    })).results;
    assert.deepEqual(results.map(result => [result.ok, result.error]), [[false, 'CONFLICT'], [true, undefined]]);
    assert.equal((await get(explicit)).workflow.flowV2.closedByHand.reason, '整批結案');
    console.log('API and available browser checks passed');
  }
} finally {
  await kit.stop();
}
