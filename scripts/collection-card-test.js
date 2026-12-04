import './test-home.mjs';
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { findBrowser, startKit, until } from './browser-kit.js';
import { includesCommit } from '../src/review-manifest.js';
import { registerFlowCollection } from '../src/flow-collection.js';
import { openNodeDb } from '../src/db-node.js';

const baseline = process.env.CARD_GROUP_BASELINE;
const start = baseline ? (await import(pathToFileURL(path.join(baseline, 'scripts/browser-kit.js')))).startKit : startKit;
const kit = await start('card-group');

async function verifyDeploymentCollection() {
  const db = openNodeDb(path.join(kit.dir, 'compare-fixture.db'));
  try {
    const deploySha = 'd'.repeat(40), childSha = 'a'.repeat(40), missingSha = 'b'.repeat(40);
    const repo = { url: 'https://github.com/aigile/fixture', primary: true };
    const times = ['2026-12-03T09:00:00.000Z', '2026-12-03T10:00:00.000Z'];
    const now = () => times[1];
    const mockFetch = async url => {
      const sha = /compare\/([a-z0-9]{40})/.exec(url)?.[1];
      assert.ok(sha === childSha || sha === missingSha);
      return Response.json({ status: sha === childSha ? 'ahead' : 'diverged',
        base_commit: { sha }, merge_base_commit: { sha: sha === childSha ? sha : 'c'.repeat(40) } });
    };
    const api = registerFlowCollection({ route() {}, db, cardKey: c => 'TEST-' + c.seq,
      repoKeyOf: async () => '', gitFetch: mockFetch, nowIso: now });
    const titles = ['測試商店 v1.2.0 上線', '會員點數', '購物車運費'];
    for (const [i, title] of titles.entries()) {
      await db.run('INSERT INTO cards (uid,title,created_by,created_at,updated_at) VALUES (?,?,?,?,?)',
        'fake-' + i, title, 'fixture', times[0], times[0]);
    }
    for (const [from, commitSha] of [[2, childSha], [3, missingSha]]) {
      await db.run("INSERT INTO card_step_events (card_seq,step_id,ev,value,by_id,at) VALUES (1,'_stage','stageJoin',?,'system',?)",
        JSON.stringify({ from, commitSha }), times[0]);
    }
    const flow = { id: 'release', steps: [{ id: 'deploy', action: 'deploy', name: '請示上線' }],
      collection: { stepId: 'deploy', late: 'keep', verify: 'commit' } };
    const project = await db.get('SELECT * FROM cards WHERE seq = 1');
    const input = { flow, asks: [{ id: 'ask', created_at: times[1], author_id: 'fixture' }], repos: [repo],
      v2: { events: [], lock: { revision: 1 } }, marks: [], people: new Map([['fixture', { name: '測試發布人' }]]) };
    const steps = [{ stepId: 'deploy', action: 'deploy', name: '請示上線', status: 'ready' }];
    const result = await api.sync(project, input, steps, {}, null, () => ({ sha: deploySha, repo: repo.url, messageId: 'ask' }), false);
    assert.deepEqual(result.current.children.map(x => x.cardId), ['TEST-2']);
    assert.equal(result.current.children[0].check.deploy, deploySha);
    assert.equal(result.waiting[0].cardId, 'TEST-3');
    assert.equal(result.waiting[0].check.result, 'different');
    assert.equal(result.deployment.version, 'v1.2.0');
    assert.deepEqual(await api.scope(project, flow), new Set([2]));
  } finally { db.close(); }
}

try {
  const ok = r => { assert.ok(r.status < 300, JSON.stringify(r)); return r.body; };
  const join = async name => {
    const r = ok(await kit.call(null, '/api/join', 'POST', { name, role: 'PO' }));
    return { id: r.participant.participantId, token: r.token };
  };
  const lead = await join('測試負責人');
  const reviewer = await join('測試驗收人');
  const { id: pj, slug: projectSlug } = ok(await kit.call(lead.token, '/api/projects')).items[0];
  const base = '/api/projects/' + encodeURIComponent(pj), endpoint = base + '/workflow';
  ok(await kit.call(lead.token, '/api/participants/' + reviewer.id + '/projects', 'PUT', { projects: [pj] }));
  const step = (id, name, dependsOn = [], pass = []) => ({
    id, name, version: 2, scope: 'card', action: 'custom', dependsOn, assignee: { kind: 'person', id: lead.id },
    skipWhen: 'never', approval: { required: false, count: 1, allowAuthor: false, eligibleIds: [] },
    conditions: { before: [], pass }
  });
  const flow = (id, name, steps, extra = {}) => ({ id, name, steps, cardTypes: [], isDefault: false, emergency: false, ...extra });
  const source = flow('source', '功能開發', [step('work', '驗證功能')], { isDefault: true, next: { flowId: 'spec', join: true, title: '示範商店會員中心規格書' } });
  const specFlow = flow('spec', '規格書（集合）', [
    step('cut', '鎖版'),
    step('signoff', '驗收', ['cut'], [{ id: 'accept', type: 'approve', who: [{ kind: 'person', id: reviewer.id }], back: { to: 'cut', max: 3 } }])
  ]);
  if (!baseline) specFlow.collection = { stepId: 'cut', late: 'ask', askId: reviewer.id, verify: 'none', title: '示範商店下一版規格書' };
  const read = id => kit.call(lead.token, '/api/cards/' + id).then(ok);
  const done = (id, stepId) => kit.call(lead.token, '/api/cards/' + id + '/steps', 'POST', { stepId, status: 'done' }).then(ok);
  const decide = (id, result, reason) => kit.call(reviewer.token, '/api/cards/' + id + '/steps/signoff/decide', 'POST', {
    conditionId: 'accept', result, ...(reason ? { reason } : {})
  }).then(ok);
  const todo = token => kit.call(token || reviewer.token, '/api/flow-collections/late').then(ok).then(r => r.items);
  const late = (id, action, cards, token = reviewer.token) => kit.call(token, '/api/cards/' + id + '/collection/late', 'POST', { action, cards });
  const child = async title => {
    const c = ok(await kit.call(lead.token, '/api/cards', 'POST', { project: pj, type: '工作', title, requestId: title, ownerId: lead.id, status: '進行中' }));
    await done(c.cardId, 'work');
    return c.cardId;
  };
  async function save(flows) {
    const { revision } = ok(await kit.call(lead.token, endpoint));
    return kit.call(lead.token, endpoint, 'PUT', { mode: 'configured', baseRevision: revision, repositories: [], flows });
  }
  ok(await kit.call(lead.token, base + '/flow-v2', 'PUT', { on: true }));
  if (!baseline) assert.equal((await save([source, { ...specFlow, collection: { ...specFlow.collection, verify: 'commit' } }])).status, 400);
  ok(await save([source, specFlow]));
  if (!baseline) assert.deepEqual(ok(await kit.call(lead.token, endpoint)).flows.find(x => x.id === 'spec').collection, specFlow.collection);

  const a = await child('點數折抵規則');
  const b = await child('出貨地址管理');
  const parent = (await read(a)).workflow.stage.to.cardId;
  assert.equal((await read(b)).workflow.stage.to.cardId, parent);
  if (baseline) assert.deepEqual((await read(parent)).workflow.stage.joined.map(x => x.cardId), [a, b]);
  if (!baseline) {
    await verifyDeploymentCollection();
    assert.deepEqual((await read(parent)).workflow.collection.waiting.map(x => x.cardId), [a, b]);
    await done(parent, 'cut');
    const firstCut = (await read(parent)).workflow.collection.current;
    assert.equal(firstCut.version, 1);
    assert.deepEqual(firstCut.children.map(x => x.cardId), [a, b]);

    const after = await child('生日優惠券');
    const moving = await child('商品到貨通知');
    const moving2 = await child('地址簿備註');
    assert.deepEqual((await todo())[0].children.map(x => x.cardId), [after, moving, moving2]);
    assert.deepEqual(await todo(lead.token), []);
    assert.equal((await late(parent, 'move', [moving], lead.token)).status, 403);
    ok(await late(parent, 'keep', [after]));
    assert.equal((await todo())[0].children.length, 2);

    const selection = await Promise.all([late(parent, 'move', [moving]), late(parent, 'move', [moving2])]);
    selection.forEach(ok);
    const next = (await read(moving)).workflow.stage.to.cardId;
    assert.notEqual(next, parent);
    assert.equal((await read(moving2)).workflow.stage.to.cardId, next);
    assert.equal((await read(next)).title, '示範商店下一版規格書');
    assert.equal((await read(next)).workflow.collection.waiting.length, 2);
    assert.equal((await read(parent)).workflow.collection.waiting.find(x => x.cardId === moving).movedTo, next);
    assert.deepEqual(await todo(), []);

    await decide(parent, 'reject', '補入已確認的需求');
    await done(parent, 'cut');
    const repeated = (await read(parent)).workflow.collection;
    assert.equal(repeated.current.version, 1);
    assert.ok(repeated.current.at > firstCut.at);
    assert.deepEqual(repeated.current.children.map(x => x.cardId), [a, b, after]);
    assert.deepEqual(repeated.waiting.map(x => x.cardId), [moving, moving2]);
    await decide(parent, 'approve');
    await done(parent, 'signoff');
    assert.equal((await read(parent)).status, '已完成');
    assert.equal((await read(after)).status, '已完成');
    assert.equal((await read(moving)).status, '進行中');

    const fromSha = 'a'.repeat(40), toSha = 'b'.repeat(40);
    const comparison = status => async url => {
      assert.equal(url, 'https://api.github.com/repos/aigile/fixture/compare/' + fromSha + '...' + toSha + '?per_page=1');
      return Response.json({ status, base_commit: { sha: fromSha }, merge_base_commit: { sha: status === 'ahead' ? fromSha : 'c'.repeat(40) } });
    };
    const repo = { url: 'https://github.com/aigile/fixture' };
    assert.equal(await includesCommit(repo, fromSha, toSha, { fetchImpl: comparison('ahead') }), true);
    assert.equal(await includesCommit(repo, fromSha, toSha, { fetchImpl: comparison('diverged') }), false);
    assert.equal(await includesCommit(repo, fromSha, fromSha, { fetchImpl: () => assert.fail('same SHA needs no network') }), true);
  }

  const shots = process.env.CARD_GROUP_SHOTS;
  if (findBrowser()) {
    const { js, cdp, login } = await kit.browser(1280, 940);
    await cdp('Page.enable');
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 940, deviceScaleFactor: 1, mobile: false });
    await cdp('Page.addScriptToEvaluateOnNewDocument', {
      source: "window.__errors=[];addEventListener('error',e=>__errors.push(e.message));addEventListener('unhandledrejection',e=>__errors.push(String(e.reason)));"
    });
    const q = sel => 'document.querySelector(' + JSON.stringify(sel) + ')';
    const has = sel => js('!!' + q(sel));
    const click = sel => js(q(sel) + '.click()');
    const shot = async (name, target) => {
      await js(q(target) + ".scrollIntoView({block:'center'}); true");
      assert.equal(await js('window.innerWidth'), 1280);
      assert.deepEqual(await js('window.__errors'), []);
      if (!shots) return;
      await mkdir(shots, { recursive: true });
      const r = await cdp('Page.captureScreenshot', { format: 'png' });
      await writeFile(path.join(shots, name + '.png'), Buffer.from(r.result.data, 'base64'));
    };
    const slug = '/p/' + encodeURIComponent(projectSlug || pj);
    await login(lead.token, slug + '/settings/workflow');
    await until(() => has('[data-settings-edit-workflow]'), 15000, '流程設定');
    await click('[data-settings-edit-workflow]');
    const editorPick = '.fe-page [data-flow-pick]';
    const editorBoard = '.fe-page [data-flow-board="spec"]';
    await until(() => has(editorPick), 15000, '編輯器的流程選單');
    await js(`(() => { const pick = ${q(editorPick)}; pick.value = 'spec'; pick.dispatchEvent(new Event('change')); })()`);
    await until(() => has(editorBoard + ' .fe-node[data-id="cut"]'), 10000, '編輯器的鎖版步驟');
    await click(editorBoard + ' .fe-node[data-id="cut"]');
    await until(() => has(editorBoard + ' [data-drawer="cut"]'), 10000, '鎖版步驟設定');
    if (!baseline) {
      assert.equal(await js(q('[data-collection="point"]') + '.checked'), true);
      assert.equal(await js(q('[data-collection="verify"][value="commit"]') + '.disabled'), true);
      assert.equal(await js(q('.fe-node[data-id="cut"] .fe-release-tag') + '.innerText'), '拍版');
    }
    await shot((baseline ? 'before' : 'after') + '-settings-1280', '[data-drawer="cut"]');

    await login(lead.token, slug + '/work');
    await until(() => has('[data-card="' + parent + '"]'), 15000, '集合卡');
    await click('[data-card="' + parent + '"]');
    const view = baseline ? '[data-flow-stage-joined]' : '[data-flow-collection]';
    await until(() => has(view), 10000, '子卡清單');
    const body = await js(q(view) + '.innerText');
    assert.match(body, /點數折抵規則/);
    if (!baseline) {
      assert.match(body, /已納入 v1/);
      assert.match(body, /驗收只算已納入的 3 張/);
      assert.match(body, /移到/);
      assert.equal(await js(q(view) + '.getBoundingClientRect().right <= innerWidth'), true);
    }
    await shot((baseline ? 'before' : 'after') + '-children-1280', view);
  }
  console.log('collection-card-test：通過');
} finally { await kit.stop(); }
