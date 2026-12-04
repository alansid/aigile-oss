import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { startKit, until } from './browser-kit.js';
import { stopServer } from './test-process.js';

const requests = [], secret = 'fixture-key-do-not-record';
let replyStatus = 200;
const receiver = http.createServer(async (request, response) => {
  let body = '';
  for await (const chunk of request) body += chunk;
  requests.push({ body: JSON.parse(body), headers: request.headers });
  response.writeHead(replyStatus, { 'content-type': 'application/json' });
  response.end(JSON.stringify({ accepted: replyStatus === 200, echo: request.headers.authorization, token: secret }));
}).listen(0, '127.0.0.1');
await once(receiver, 'listening');
const origin = 'http://127.0.0.1:' + receiver.address().port;
process.env.FLOW_EXT_TEST_ORIGIN = origin;
process.env.SCHEDULE_EVERY_MS = '300';
const kit = await startKit('flow-deliveries');
try {
  const ok = result => { assert.ok(result.status < 300, JSON.stringify(result.body)); return result.body; };
  const join = async (name, role) => ok(await kit.call(null, '/api/join', 'POST', { name, role }));
  const owner = await join('管理員', 'PO'), member = await join('一般成員', 'QA');
  const project = ok(await kit.call(owner.token, '/api/projects')).items[0].id;
  ok(await kit.call(owner.token, `/api/participants/${member.participant.participantId}/projects`, 'PUT', { projects: [project] }));
  const ext = '/api/projects/' + encodeURIComponent(project) + '/flow-ext';
  const cfg = { name: '測試接收端', kind: 'notify', url: origin + '/events', turnOn: true,
    auth: { type: 'bearer', secret }, subscriptions: ['card.created', 'card.status', 'card.closed', 'message.ask', 'review.pass'],
    cardTypes: ['工作'], retry: 1, timeoutSec: 5, body: { mode: 'json', text: '{"event":{{event}},"card":"{{card}}","title":"{{title}}","message":"{{message}}"}' } };
  assert.equal((await kit.call(owner.token, ext + '/connections', 'POST', { ...cfg, body: { mode: 'json', text: '{"a":{{titel}}}' } })).status, 400);
  assert.equal((await kit.call(owner.token, ext + '/connections', 'POST', { ...cfg, subscriptions: ['message.all'] })).status, 400);
  const { created: id } = ok(await kit.call(owner.token, ext + '/connections', 'POST', cfg));
  const history = ext + '/deliveries';
  const items = async (token = owner.token) => ok(await kit.call(token, history)).items;
  const detail = async row => ok(await kit.call(owner.token, history + '/' + row.id));
  let n = 0;
  const create = async (title, type = '工作') => ok(await kit.call(owner.token, '/api/cards', 'POST', {
    project, type, title, requestId: 'delivery-' + (++n), status: '待處理',
  }));
  const message = (text, cardId) => kit.call(owner.token, '/api/messages', 'POST', { text, cardId, project, replyFrom: [], requestId: 'delivery-message-' + (++n) });
  const waitFor = (test, label) => until(test, 12000, label);

  const card = await create('字串 "有引號" \\ 還有反斜線');
  await create('類型不符', '人類紀錄');
  ok(await message('一般訊息', card.cardId));
  ok(await message('[需確認] 請看這張卡', card.cardId));
  ok(await message('[需確認] 沒有關聯卡，不符合類型篩選'));
  const seq = kit.get('SELECT seq FROM cards WHERE title=?', '字串 "有引號" \\ 還有反斜線').seq;
  kit.sql("UPDATE cards SET status='已完成' WHERE seq=?", seq);
  kit.sql("INSERT INTO card_reviews (id,card_seq,project,ev,version,actor_id,at) VALUES ('delivery-review',?,?,'pass',?,?,?)",
    seq, project, 'c'.repeat(40), owner.participant.participantId, new Date().toISOString());
  await waitFor(() => requests.length === 5, '五個明確訂閱的事件');
  const events = requests.map(r => r.body.event).sort();
  assert.deepEqual(events, ['card.closed', 'card.created', 'card.status', 'message.ask', 'review.pass']);
  assert.equal(requests.find(r => r.body.event === 'message.ask').body.message, '[需確認] 請看這張卡');
  assert.equal(requests.find(r => r.body.event === 'card.created').body.title, '字串 "有引號" \\ 還有反斜線');
  assert.ok(requests.every(r => r.headers.authorization === 'Bearer ' + secret));
  const sent = await waitFor(async () => (await items()).find(r => r.event === 'card.created' && r.state === 'ok'), '紀錄完成');
  const info = await detail(sent);
  assert.equal(info.request.headers.Authorization, '••••');
  assert.match(info.response, /••••/);
  assert.ok(!JSON.stringify(info).includes(secret));
  const guest = (await items(member.token)).find(r => r.id === sent.id);
  assert.deepEqual(Object.keys(guest).sort(), ['at', 'card', 'id', 'state']);
  assert.equal((await kit.call(member.token, history + '/' + sent.id)).status, 403);
  assert.equal((await kit.call(member.token, history + '/' + sent.id + '/replay', 'POST', {})).status, 403);
  const replay = ok(await kit.call(owner.token, history + '/' + sent.id + '/replay', 'POST', {}));
  await waitFor(async () => (await items()).some(r => r.id === replay.id && r.state === 'ok'), '重送完成');
  assert.deepEqual(requests.at(-1).body, requests.find(r => r.body.event === 'card.created').body);
  assert.notEqual(requests.at(-1).headers['x-aigile-run'], requests[0].headers['x-aigile-run']);

  replyStatus = 503;
  const retry = await create('自動重試');
  const queued = await waitFor(async () => (await items()).find(r => r.card === retry.cardId && r.state === 'queued'), '等待自動重送');
  const before = requests.length;
  kit.sql('UPDATE flow_deliveries SET next_at=0 WHERE id=?', queued.id);
  await waitFor(async () => (await items()).some(r => r.id === queued.id && r.state === 'failed' && r.tries === 2), '重試耗盡');
  assert.equal(requests.length, before + 1);
  assert.equal(requests.at(-1).headers['x-aigile-run'], queued.id);

  ok(await kit.call(owner.token, ext + '/connections/' + id, 'PUT', { retry: 0, autoPause: true }));
  for (let i = 0; i < 2; i++) {
    const failed = await create('失敗 ' + i);
    await waitFor(async () => (await items()).some(r => r.card === failed.cardId && r.state === 'failed'), '永久失敗');
  }
  await waitFor(async () => !ok(await kit.call(owner.token, ext)).connections[0].enabled, '連續三筆後自動暫停');
  assert.equal((await items(member.token)).length, 0, '成員看不到暫停連線紀錄');
  ok(await kit.call(owner.token, ext + '/connections/' + id, 'DELETE'));
  assert.ok(await detail(sent), '刪除連線仍保留管理員紀錄');
  assert.equal((await kit.call(owner.token, history + '/' + sent.id + '/replay', 'POST', {})).status, 409);

  kit.sql('UPDATE flow_deliveries SET created_at=? WHERE id=?', Date.now() - 31 * 86400000, sent.id);
  assert.equal((await kit.call(owner.token, history + '/' + sent.id)).status, 404);
  await waitFor(() => !kit.get('SELECT id FROM flow_deliveries WHERE id=?', sent.id), '到期實體清除');
  console.log('flow-deliveries-test：全部通過');
} finally {
  await kit.stop();
  await stopServer(receiver);
}
