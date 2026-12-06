import assert from 'node:assert/strict';
import { startKit } from './browser-kit.js';

const kit = await startKit('owner-transfer');
try {
  const po = await kit.deviceJoin('Owner', 'owner-po');
  const ux = await kit.deviceJoin('Designer', 'designer-ux');
  const qa = await kit.deviceJoin('Reviewer', 'reviewer-qa');
  const { call } = kit;
  async function api(person, path, method, body) {
    const res = await call(person.token, path, method, body);
    assert.ok(res.status < 300, JSON.stringify(res.body));
    return res.body;
  }
  const { id: project } = (await api(po, '/api/projects')).items[0];
  const id = person => person.participant.participantId;
  for (const person of [ux, qa]) {
    await api(po, '/api/participants/' + id(person) + '/projects', 'PUT', { projects: [project] });
  }

  const path = '/api/projects/' + encodeURIComponent(project);
  const workflow = path + '/workflow';
  const step = (stepId, name, person, dependsOn = []) => ({
    id: stepId, name, dependsOn, action: 'custom', scope: 'card', version: 2,
    skipWhen: 'never', assignee: { kind: 'person', id: id(person) },
    approval: { required: false, count: 1, allowAuthor: false, eligibleIds: [] },
  });
  await api(po, path + '/flow-v2', 'PUT', { on: true });
  await api(po, workflow, 'PUT', {
    mode: 'configured', baseRevision: (await api(po, workflow)).revision, repositories: [],
    flows: [{ id: 'flow', name: 'Delivery', cardTypes: [], isDefault: true, emergency: false,
      steps: [step('design', 'Design', ux), step('review', 'Review', qa, ['design'])] }],
  });
  const card = await api(po, '/api/cards', 'POST', {
    project, title: 'Owner transfer fixture', ownerId: id(po), status: '進行中', requestId: 'owner-transfer',
  });
  const cardPath = '/api/cards/' + card.cardId;
  const detail = () => api(po, cardPath);
  const ownerOf = c => c.owner?.participantId;

  const first = await detail();
  assert.equal(ownerOf(first), id(ux), 'first assigned step owns the card');
  assert.ok(first.log.some(entry => entry.text.includes('流程轉給 Designer')));

  await api(ux, cardPath + '/steps', 'POST', { stepId: 'design', status: 'done' });
  const second = await detail();
  assert.equal(ownerOf(second), id(qa), 'successor owns the card');
  assert.ok(second.log.some(entry => entry.text.includes('流程轉給 Reviewer')));
  const refreshed = await detail();
  assert.equal(refreshed.log.filter(entry => entry.text.includes('流程轉給 Reviewer')).length, 1);
  const mine = await api(qa, '/api/cards?owner=' + id(qa));
  assert.ok(mine.items.some(item => item.cardId === card.cardId), 'assignee sees the card in own list');
  await api(qa, cardPath + '/steps', 'POST', { stepId: 'review', status: 'done' });
  assert.equal(ownerOf(await detail()), id(po), 'completed card returns to its creator');
  console.log('flow-owner-transfer: passed');
} finally {
  await kit.stop();
}
