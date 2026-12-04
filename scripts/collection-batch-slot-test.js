import './test-home.mjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join as joinPath } from 'node:path';
import { findBrowser, startKit, until } from './browser-kit.js';
import { batchTrigger, nextBatchSlot } from '../src/collection-start.js';
import { registerFlowCollection } from '../src/flow-collection.js';
import { openNodeDb } from '../src/db-node.js';

const between = (start, times, now) => batchTrigger(start, times.map(at => ({ at })), Date.parse(now));
const schedule = { period: 'weekly', time: '14:00', days: [2, 4] };
const tuesday = '2026-12-01T06:00:00.000Z', thursday = '2026-12-03T06:00:00.000Z';
assert.equal(new Date(nextBatchSlot(schedule, Date.parse(tuesday), false)).toISOString(), thursday);
assert.equal(between({ schedule }, [], thursday), null, 'a scheduled slot cannot open an empty batch');
assert.equal(between({ schedule }, ['2026-12-01T06:01:00.000Z'], '2026-12-01T06:05:00.000Z'), null, 'joining after a missed slot waits for the next one');
assert.deepEqual(between({ count: 2, schedule }, ['2026-12-01T05:50:00.000Z', '2026-12-01T05:59:00.000Z'], tuesday),
  { reason: 'count', at: '2026-12-01T05:59:00.000Z' });
assert.deepEqual(between({ count: 2, schedule }, ['2026-12-01T05:50:00.000Z', '2026-12-01T06:02:00.000Z'], '2026-12-01T06:03:00.000Z'),
  { reason: 'schedule', at: tuesday });

const db = openNodeDb(':memory:');
try {
  const joinedBefore = '2026-12-01T05:55:00.000Z', observed = '2026-12-01T06:05:00.000Z';
  const f = { id: 'scheduled', steps: [{ id: 'freeze', name: '鎖版' }], collection: { stepId: 'freeze', verify: 'none', start: { schedule } } };
  for (const seq of [1, 2]) {
    await db.run('INSERT INTO cards (seq, uid,title,created_by,created_at,updated_at,project) VALUES (?,?,?,?,?,?,?)',
      seq, `fixture-${seq}`, `Batch ${seq}`, 'system', joinedBefore, joinedBefore, 'platform');
    await db.run('INSERT INTO card_flows (card_seq,flow_id,revision,snapshot,set_by,at) VALUES (?,?,?,?,?,?)', seq, f.id, 1, JSON.stringify(f), 'system', joinedBefore);
  }
  await db.run("INSERT INTO card_step_events (card_seq,step_id,ev,value,by_id,at) VALUES (1,'_stage','stageJoin','{\"from\":9}','system',?)", joinedBefore);
  await db.run("INSERT INTO card_step_events (card_seq,step_id,ev,value,by_id,at) VALUES (1,'_stage','stageJoin','{\"from\":10}','system',?)", observed);
  const advanced = [];
  const timer = registerFlowCollection({ route() {}, db, nowIso: () => observed, v2On: async () => true, peopleMap: async () => new Map(),
    after: async c => advanced.push(c.seq) });
  assert.equal(await timer.tick(Date.parse(observed)), 1);
  assert.equal(await timer.tick(Date.parse(observed)), 0);
  assert.deepEqual(advanced, [1]);
  const cuts = await db.all("SELECT at, value FROM card_step_events WHERE ev = 'collectionCut'");
  assert.deepEqual(cuts.map(c => [c.at, JSON.parse(c.value).start]), [[tuesday, 'schedule']]);
  assert.deepEqual(await timer.scope({ seq: 1 }, f), new Set([9]));
} finally { db.close(); }

const kit = await startKit('batch-slot');
try {
  const ok = r => { assert.ok(r.status < 300, JSON.stringify(r)); return r.body; };
  const join = async name => {
    const r = ok(await kit.call(null, '/api/join', 'POST', { name, role: 'PO' }));
    return { id: r.participant.participantId, token: r.token };
  };
  const lead = await join('測試負責人'), member = await join('測試成員');
  const { id: project, slug } = ok(await kit.call(lead.token, '/api/projects')).items[0];
  const base = '/api/projects/' + encodeURIComponent(project);
  ok(await kit.call(lead.token, '/api/participants/' + member.id + '/projects', 'PUT', { projects: [project] }));
  ok(await kit.call(lead.token, base + '/repo', 'PUT', { items: [{ url: 'https://github.com/example/sample', name: '示範商店', primary: true }] }));
  ok(await kit.call(lead.token, base + '/flow-v2', 'PUT', { on: true }));
  const step = (id, name) => ({ id, name, version: 2, action: 'custom', scope: 'card',
    dependsOn: [], assignee: { kind: 'person', id: lead.id }, skipWhen: 'never',
    approval: { required: false, count: 1, allowAuthor: false, eligibleIds: [] }, conditions: { before: [], pass: [] }
  });
  const dev = { id: 'dev', name: '開發', isDefault: true, emergency: false, cardTypes: [], steps: [step('code', '完成開發')],
    next: { flowId: 'batch', join: true, title: '示範版本 v{版號}' } };
  const system = (id, name, action, dependsOn, required = false) => ({ ...step(id, name), action, scope: 'batch', dependsOn,
    approval: { required, count: 1, allowAuthor: true, eligibleIds: [lead.id] } });
  const laterInTaipei = new Date(Date.now() + 10 * 60 * 60_000).toISOString().slice(11, 16);
  const batch = { id: 'batch', name: '集合', isDefault: false, emergency: false, cardTypes: ['阻塞'],
    steps: [step('freeze', '鎖版'), system('integrate', '整合測試', 'integrate', ['freeze']), system('publish', '發布版部署', 'deploy', ['integrate'], true)],
    collection: { stepId: 'freeze', late: 'keep', verify: 'none', title: '示範版本 v{版號}',
      start: { count: 2, manual: 'lead', schedule: { period: 'daily', time: laterInTaipei } }, urgent: { flowId: 'emergency', who: 'lead' } } };
  const emergency = { id: 'emergency', name: '緊急部署', isDefault: true, emergency: true, cardTypes: [],
    steps: [step('quick-tests', '相關測試'), system('urgent-deploy', '緊急部署', 'deploy', ['quick-tests'], true)] };
  const revision = ok(await kit.call(lead.token, base + '/workflow')).revision;
  ok(await kit.call(lead.token, base + '/workflow', 'PUT', { mode: 'configured', baseRevision: revision, repositories: [], flows: [dev, batch, emergency] }));
  const read = id => kit.call(lead.token, '/api/cards/' + id).then(ok);
  const mark = (id, stepId, sha) => kit.call(lead.token, '/api/cards/' + id + '/steps', 'POST', { stepId, status: 'done', ...(sha ? { sha } : {}) });
  const add = async name => {
    const r = ok(await kit.call(lead.token, '/api/cards', 'POST', { project, type: '工作', title: name, requestId: name, ownerId: lead.id }));
    ok(await mark(r.cardId, 'code'));
    return r.cardId;
  };
  const first = await add('甲功能'), parent = (await read(first)).workflow.stage.to.cardId;
  let detail = await read(parent);
  assert.equal(detail.title, '示範版本 v1');
  assert.equal(detail.flow.kind, 'collecting');
  assert.deepEqual([detail.workflow.collection.collecting.count, detail.workflow.collection.collecting.limit], [1, 2]);
  assert.equal(detail.workflow.next.length, 0);
  assert.equal((await mark(parent, 'freeze')).status, 409);
  assert.equal((await kit.call(lead.token, '/api/cards/' + parent + '/flow-jump', 'POST', { stepId: 'freeze', reason: '檢驗開批門檻' })).status, 409);
  assert.equal((await kit.call(member.token, '/api/cards/' + parent + '/collection/start', 'POST', {})).status, 403);

  const second = await add('乙功能');
  detail = await read(parent);
  assert.equal(detail.workflow.collection.current.start, 'count');
  assert.deepEqual(detail.workflow.collection.current.children.map(x => x.cardId), [first, second]);
  assert.equal(detail.workflow.next[0].stepId, 'freeze');

  const third = await add('丙功能'), next = (await read(third)).workflow.stage.to.cardId;
  assert.notEqual(next, parent);
  const nextDetail = await read(next);
  assert.equal(nextDetail.title, '示範版本 v2');
  assert.equal(nextDetail.workflow.collection.collecting.version, 2);
  assert.equal(nextDetail.workflow.collection.collecting.count, 1);
  assert.equal((await read(parent)).workflow.collection.current.children.length, 2);

  ok(await mark(parent, 'freeze'));
  ok(await mark(parent, 'integrate', 'b'.repeat(40)));
  const rush = (token, reason) => kit.call(token, '/api/cards/' + second + '/collection/urgent', 'POST', { reason });
  assert.equal((await rush(member.token, '客服高優先')).status, 403);
  assert.equal((await rush(lead.token, '  ')).status, 400);
  ok(await rush(lead.token, '客服高優先'));
  const moved = await read(second);
  assert.equal(moved.workflow.flowId, emergency.id);
  assert.equal(moved.workflow.urgent.reason, '客服高優先');
  assert.equal(moved.workflow.urgent.parentId, parent);
  assert.equal(moved.workflow.stage, undefined);
  assert.deepEqual((await read(parent)).workflow.collection.current.children.map(x => x.cardId), [first]);
  const shots = process.env.BATCH_SLOT_SHOTS;
  if (shots) {
    assert.ok(findBrowser(), '1280px screenshot verification requires a browser');
    await mkdir(shots, { recursive: true });
    const { js, cdp, login } = await kit.browser(1280, 940);
    await cdp('Page.enable');
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 940, deviceScaleFactor: 1, mobile: false });
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: 'window.__errors=[];addEventListener("error",e=>__errors.push(e.message));' });
    const el = q => `document.querySelector(${JSON.stringify(q)})`;
    const wait = q => until(() => js(`!!${el(q)}`), 15000, q);
    const click = async q => { await wait(q); await js(`${el(q)}.click()`); };
    const shot = async (name, focus) => {
      if (focus) await js(`${el(focus)}.scrollIntoView({block:'center'})`);
      assert.equal(await js('window.innerWidth'), 1280);
      assert.deepEqual(await js('window.__errors'), []);
      const png = await cdp('Page.captureScreenshot', { format: 'png' });
      await writeFile(joinPath(shots, name + '.png'), Buffer.from(png.result.data, 'base64'));
    };
    const projectUrl = '/p/' + encodeURIComponent(slug || project);
    await login(lead.token, projectUrl + '/settings/workflow');
    await click('[data-settings-edit-workflow]');
    await wait('[data-flow-pick]');
    await js("(() => { const pick = document.querySelector('[data-flow-pick]'); pick.value = 'batch'; pick.dispatchEvent(new Event('change')); })()");
    await click('[data-flow-board="batch"] .fe-node[data-id="freeze"]');
    await wait('[data-flow-board="batch"] [data-batch="schedule"]');
    assert.equal(await js(`${el('[data-batch="count"]')}.checked`), true);
    assert.equal(await js(`${el('[data-batch="manual"]')}.checked`), true);
    assert.equal(await js(`${el('[data-batch="flow"]')}.value`), emergency.id);
    await shot('after-settings-1280', '[data-batch="who"]');

    await login(lead.token, projectUrl + '/work');
    await click('[data-view="B"]');
    await wait(`.ctile-urgent[data-card="${second}"]`);
    await shot('after-urgent-board-1280', `.ctile-urgent[data-card="${second}"]`);
    await click(`[data-card="${next}"]`);
    await wait('[data-flow-collection]');
    const panel = await js(`${el('[data-flow-collection]')}.innerText`);
    assert.match(panel, /已收 1／2 張/);
    assert.match(panel, /現在開始這一批/);
    await shot('after-collecting-1280', '[data-flow-collection]');
  }
  ok(await mark(second, 'quick-tests'));
  const sha = 'a'.repeat(40);
  assert.equal((await mark(second, 'urgent-deploy', sha)).status, 409);
  const ask = ok(await kit.call(member.token, '/api/messages', 'POST', { project, text: `[需確認] ${second} 緊急部署\n請同意部署：${sha}`,
    recipientIds: [lead.id], replyFrom: [lead.id], cardId: second, requestId: 'urgent-ask' }));
  ok(await kit.call(lead.token, '/api/messages', 'POST', { project, text: `[回覆] 同意部署：${sha}`, replyToMessageId: ask.messageId, requestId: 'urgent-agree' }));
  ok(await mark(second, 'urgent-deploy', sha));
  const retest = await read(parent);
  assert.equal(retest.workflow.steps.find(s => s.stepId === 'integrate').status, 'ready');
  assert.equal(retest.workflow.collection.urgentBase.sha, sha);
  assert.equal(retest.workflow.next[0].stepId, 'integrate');
  assert.equal((await mark(parent, 'publish', sha)).status, 409);
  assert.equal((await mark(parent, 'integrate')).status, 409);
  ok(await mark(parent, 'integrate', sha));
  assert.equal((await read(next)).workflow.collection.urgentBase.sha, sha);

  const manual = () => kit.call(lead.token, '/api/cards/' + next + '/collection/start', 'POST', {});
  const result = (await Promise.all([manual(), manual()])).map(ok);
  assert.equal(result.filter(r => r.started).length, 1, 'simultaneous presses capture one cutoff');
  const started = (await read(next)).workflow.collection.current;
  assert.deepEqual([started.version, started.start, started.children[0].cardId], [2, 'manual', third]);
  console.log('collection-batch-slot-test：通過');
} finally { await kit.stop(); }
