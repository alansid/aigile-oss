import './test-home.mjs';
import assert from 'node:assert/strict';
import { startKit } from './browser-kit.js';

const kit = await startKit('first-turn');
try {
  const { call, get, sql } = kit;
  const ok = r => {
    assert.ok(r.status < 300, `${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };
  const owner = ok(await call(null, '/api/join', 'POST', { name: '劉昱志', role: 'PO' }));
  const project = ok(await call(owner.token, '/api/projects')).items[0].id;
  const settings = '/api/projects/' + encodeURIComponent(project);
  async function addDev(name) {
    const { participantId } = ok(await call(owner.token, '/api/my-ais', 'POST', {
      name, projects: [project], roleKey: 'PG', role: 'PG', duties: 'd', style: 's', autonomy: 'a', mustConfirm: 'm', handoff: 'h',
    }));
    return { id: participantId, token: kit.aiToken(participantId) };
  }
  const dev = await addDev('小程'), other = await addDev('小碼');
  ok(await call(dev.token, '/api/me'));
  ok(await call(other.token, '/api/me'));
  const step = { version: 2, action: 'custom', completion: 'manual', scope: 'card', skipWhen: 'never',
    approval: { required: false, count: 1, allowAuthor: true, eligibleIds: [] }, conditions: { before: [], pass: [] } };
  const workflow = settings + '/workflow';
  ok(await call(owner.token, workflow, 'PUT', {
    mode: 'configured',
    baseRevision: ok(await call(owner.token, workflow)).revision,
    repositories: [],
    flows: [{ id: 'main', name: '交付', cardTypes: [], isDefault: true, emergency: false, steps: [
      { ...step, id: 'first', name: '首步', dependsOn: [], assignee: { kind: 'role', id: 'PG' } },
      { ...step, id: 'next', name: '下一步', dependsOn: ['first'], assignee: { kind: 'person', id: other.id } },
    ] }],
  }));
  async function addCard(title) {
    const { cardId } = ok(await call(owner.token, '/api/cards', 'POST', {
      project, title, requestId: title, ownerId: dev.id, status: '進行中',
    }));
    return { cardId, seq: get('SELECT seq FROM cards WHERE project = ? AND title = ?', project, title).seq };
  }
  const old = await addCard('old-lock'), lazy = await addCard('old-lazy-lock'), recent = await addCard('recent');
  const oldAt = '2026-10-01T00:00:00.000Z';
  sql('UPDATE cards SET created_at = ? WHERE seq IN (?, ?)', oldAt, old.seq, lazy.seq);
  sql('UPDATE cards SET created_at = ? WHERE seq = ?', new Date(Date.now() - 12 * 3600_000).toISOString(), recent.seq);
  ok(await call(owner.token, settings + '/flow-v2', 'PUT', { on: true }));
  const fresh = await addCard('new');

  const notes = ({ cardId }, name) => Number(get('SELECT COUNT(*) AS n FROM messages WHERE text LIKE ?', `[通知] ${cardId}「${name}」輪到你做%`).n);
  const assigns = ({ seq }) => Number(get("SELECT COUNT(*) AS n FROM card_step_events WHERE card_seq = ? AND step_id = 'first' AND ev = 'assign'", seq).n);
  const refresh = async ({ cardId }) => ok(await call(owner.token, '/api/cards/' + cardId));
  const root = card => card.workflow.steps.find(s => s.stepId === 'first');
  assert.equal(notes(fresh, '首步'), 1, '新卡建好就通知首步');
  assert.equal(assigns(fresh), 1, '新卡首步正常挑人');
  assert.equal(root(await refresh(fresh)).doer.participantId, dev.id);
  assert.equal(notes(fresh, '首步'), 1, '重算不重複通知');

  sql(`INSERT INTO card_flows (card_seq, flow_id, revision, snapshot, from_step, set_by, at)
    SELECT ?, flow_id, revision, snapshot, from_step, set_by, ? FROM card_flows WHERE card_seq = ?
    ON CONFLICT (card_seq) DO UPDATE SET at = excluded.at`, old.seq, oldAt, fresh.seq);
  for (const card of [old, lazy]) {
    const step = root(await refresh(card));
    assert.equal(step.status, 'ready', '舊卡仍可做首步');
    assert.equal(step.doer.participantId, dev.id, '保留既有負責人');
    assert.equal(notes(card, '首步'), 0, '舊卡重算不補發');
    assert.equal(assigns(card), 0, '舊卡重算不寫自動指派');
  }
  await refresh(recent);
  assert.equal(notes(recent, '首步'), 1, '24 小時內的首步仍通知');
  assert.equal(assigns(recent), 1);

  ok(await call(owner.token, `/api/cards/${old.cardId}/steps/first/assign`, 'POST', { to: other.id, reason: '改給小碼' }));
  assert.equal(notes(old, '首步'), 1, '舊卡有明確改派時通知接手人');
  assert.equal(assigns(old), 1, '只記明確改派');
  ok(await call(dev.token, `/api/cards/${lazy.cardId}/steps`, 'POST', { stepId: 'first', status: 'done' }));
  assert.equal(notes(lazy, '下一步'), 1, '舊卡實際推進時通知下一步');
  console.log('首步通知測試通過');
} finally {
  await kit.stop();
}
