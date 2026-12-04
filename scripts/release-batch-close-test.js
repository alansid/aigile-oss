import './test-home.mjs';
import assert from 'node:assert/strict';
import { startKit } from './browser-kit.js';

const kit = await startKit('release-batch');
try {
  const { call, get, sql } = kit;
  const ok = r => {
    assert.ok(r.status < 300, `${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };
  const lead = ok(await call(null, '/api/join', 'POST', { name: '發布負責人', role: 'PO' }));
  const member = ok(await call(null, '/api/join', 'POST', { name: '群組成員', role: 'PO' }));
  const ownerId = lead.participant.participantId;
  const project = ok(await call(lead.token, '/api/projects')).items[0].id;
  const settings = '/api/projects/' + encodeURIComponent(project);
  ok(await call(lead.token, '/api/participants/' + member.participant.participantId + '/projects', 'PUT', { projects: [project] }));
  const repos = [
    { url: 'https://github.com/example/plat', name: '平台版', branch: 'main', primary: true },
    { url: 'https://github.com/example/oss', name: '開源版', branch: 'main', primary: false },
  ];
  ok(await call(lead.token, settings + '/repo', 'PUT', { items: repos }));
  ok(await call(lead.token, settings + '/flow-v2', 'PUT', { on: true }));
  const step = (id, name, dependsOn = [], action = 'custom') => ({ id, name, action, dependsOn, version: 2,
    assignee: { kind: 'person', id: ownerId }, skipWhen: action === 'custom' ? 'never' : 'noUiChanges',
    approval: { required: action !== 'custom', count: 1, allowAuthor: true, eligibleIds: [ownerId] }, conditions: { before: [], pass: [] } });
  const workflow = settings + '/workflow';
  const revision = ok(await call(lead.token, workflow)).revision;
  ok(await call(lead.token, workflow, 'PUT', { mode: 'configured', baseRevision: revision, repositories: [], flows: [
    { id: 'build', name: '開發', isDefault: true, cardTypes: [], emergency: false, steps: [step('work', '工作')],
      next: { flowId: 'release', join: true, title: '一批 v1.2.3' } },
    { id: 'release', name: '發布', isDefault: false, cardTypes: [], emergency: false,
      steps: [step('freeze', '拍版'), step('open', '推開源', ['freeze'], 'pushMain'), step('deploy', '部署', ['open'], 'deploy')],
      collection: { stepId: 'freeze', late: 'ask', askId: ownerId, verify: 'none', title: '下一批' } },
  ] }));
  const read = async id => ok(await call(lead.token, '/api/cards/' + id));
  const mark = async (id, stepId, extra = {}) => ok(await call(lead.token, '/api/cards/' + id + '/steps', 'POST', { stepId, status: 'done', ...extra }));
  async function add(title) {
    const { cardId } = ok(await call(lead.token, '/api/cards', 'POST', { project, title, requestId: title, ownerId }));
    await mark(cardId, 'work');
    return { cardId, seq: get('SELECT seq FROM cards WHERE project = ? AND title = ?', project, title).seq };
  }
  const a = await add('拍版內'), cancelled = await add('已取消'), archived = await add('已封存');
  const parent = (await read(a.cardId)).workflow.stage.to.cardId;
  await mark(parent, 'freeze');
  const late = await add('拍版後'), moved = await add('已移批');
  ok(await call(lead.token, '/api/cards/' + parent + '/collection/late', 'POST', { action: 'move', cards: [moved.cardId] }));
  const next = (await read(moved.cardId)).workflow.stage.to.cardId;
  assert.notEqual(next, parent);
  sql("UPDATE cards SET status = '已取消' WHERE seq = ?", cancelled.seq);
  sql("UPDATE cards SET status = '已封存' WHERE seq = ?", archived.seq);
  sql("INSERT INTO card_step_events (card_seq,step_id,ev,value,by_id,at) VALUES (?,'work','back',?,'system',?)",
    a.seq, JSON.stringify({ range: ['work'] }), new Date(Date.now() + 1).toISOString());
  assert.equal((await read(a.cardId)).workflow.steps[0].status, 'ready', '驗證子卡尚未自己走完');
  await mark(parent, 'open', { status: 'skipped', reason: '只上平台' });
  const sha = 'a'.repeat(40);
  const ask = ok(await call(member.token, '/api/messages', 'POST', { project, text: `[需確認] ${parent} 平台部署\n請同意部署：${sha}（平台版）`,
    recipientIds: [ownerId], replyFrom: [ownerId], cardId: parent, requestId: 'release-ask' }));
  ok(await call(lead.token, '/api/messages', 'POST', { project, text: `[回覆] 同意部署：${sha}`, replyToMessageId: ask.messageId, requestId: 'release-agree' }));
  await mark(parent, 'deploy', { sha });

  const status = ({ seq }) => get('SELECT status FROM cards WHERE seq = ?', seq).status;
  assert.equal(status(a), '已完成', '上線當下結案，無須打開子卡');
  const result = await read(a.cardId);
  assert.equal(result.status, '已完成');
  assert.equal(result.workflow.next.length, 0, '重新讀卡仍結案');
  assert.equal(status(cancelled), '已取消');
  assert.equal(status(archived), '已封存');
  assert.equal(status(late), '進行中');
  assert.equal(status(moved), '進行中');
  for (let i = 0; i < 2; i++) await read(parent);
  const log = get("SELECT COUNT(*) AS n, MAX(text) AS text FROM card_log WHERE card_seq = ? AND text LIKE '%上線，自動結案'", a.seq);
  assert.equal(Number(log.n), 1, '重算不重複記錄');
  assert.match(log.text, new RegExp(`隨 ${parent}.*平台版部署.*版本 v1\\.2\\.3.*SHA ${sha}`));
  assert.doesNotMatch(log.text, /開源版/);

  await mark(next, 'freeze');
  const openSha = 'b'.repeat(40);
  const openAsk = ok(await call(member.token, '/api/messages', 'POST', { project, text: `[需確認] ${next} 開源發布\n請同意 push：${openSha}（開源版）`,
    recipientIds: [ownerId], replyFrom: [ownerId], cardId: next, requestId: 'open-ask' }));
  ok(await call(lead.token, '/api/messages', 'POST', { project, text: `[回覆] 同意 push：${openSha}`, replyToMessageId: openAsk.messageId, requestId: 'open-agree' }));
  await mark(next, 'open', { sha: openSha });
  await mark(next, 'deploy', { status: 'skipped', reason: '只發布開源版' });
  assert.equal(status(moved), '已完成', '開源版單邊發布也結案');
  const movedLog = get("SELECT text FROM card_log WHERE card_seq = ? AND text LIKE '%上線，自動結案'", moved.seq).text;
  assert.match(movedLog, new RegExp(`隨 ${next}.*開源版推主分支.*SHA ${openSha}`));
  assert.doesNotMatch(movedLog, /平台版/);
  assert.equal(status(late), '進行中');
  console.log('發布批次結案測試通過');
} finally {
  await kit.stop();
}
