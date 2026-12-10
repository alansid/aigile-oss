// 專案首頁用到的 API：描述、個人星號、團隊狀態的範圍。
// 畫面在 web/e2e/home.spec.ts、project-overview.spec.ts、team-page.spec.ts。
import assert from 'node:assert/strict';
import { startKit } from './browser-kit.js';

process.env.AIGILE_TEST_PROJECTS = '1';
process.env.TEAM_CACHE_MS = '0';
const kit = await startKit('project-overview');
try {
  const join = async (name) => (await kit.call(null, '/api/join', 'POST', { name, role: 'UX' })).body;
  const human = await join('設計驗證'),
    other = await join('專案同事');
  const call = (url, method, body) => kit.call(human.token, url, method, body);
  const items = (await call('/api/projects')).body.items;
  const pj = items[0].id,
    url = '/api/projects/' + encodeURIComponent(pj);
  assert.equal((await call(url, 'PATCH', { description: '共同開發與驗證' })).status, 200);
  assert.equal((await call(url, 'PATCH', { description: '共同開發與驗證' })).status, 200);
  const events = (await call(url + '/events')).body.items;
  assert.equal(
    events.filter((e) => e.actorId === human.participant.participantId && e.text.includes('更新專案描述')).length,
    1
  );
  assert.equal((await call(url, 'PATCH', { description: '字'.repeat(41) })).status, 400);
  for (const body of [{ starred: true }, { visit: true }])
    assert.equal((await call(url + '/preference', 'PUT', body)).status, 200);
  const prefs = (await call('/api/projects')).body.items.find((p) => p.id === pj);
  assert.ok(prefs.starred && prefs.visitedAt && prefs.description === '共同開發與驗證');
  assert.equal(
    (await call('/api/participants/' + other.participant.participantId + '/projects', 'PUT', { projects: [pj] }))
      .status,
    200
  );
  assert.equal((await kit.call(other.token, '/api/projects')).body.items.find((p) => p.id === pj).starred, false);
  const second = items.find((x) => x.id !== pj).id;
  const addAi = async (name, projects) => {
    const result = await call('/api/my-ais', 'POST', {
      name,
      projects,
      roleKey: 'PG',
      role: 'PG',
      duties: '開發',
      style: '清楚',
      autonomy: '自測',
      mustConfirm: '提交',
      handoff: '審查'
    });
    assert.equal(result.status, 201);
    return result.body.participantId;
  };
  const active = await addAi('團隊開發助手', [pj, second]),
    expired = await addAi('舊版助手', [pj]);
  kit.sql('UPDATE participants SET last_seen_at=? WHERE id=?', Date.now(), active);
  kit.sql('UPDATE participants SET token_expires_at=? WHERE id=?', Date.now() - 86400000, expired);
  const outside = await addAi('其他專案助手', [second]);
  const owner = human.participant.participantId;
  const send = async (label, project, age) => {
    const at = new Date(Date.now() - age * 86400000).toISOString();
    const mid = 'msg_sample_' + label;
    kit.sql(
      'INSERT INTO messages (id,author_id,text,project,created_at) VALUES (?,?,?,?,?)',
      mid,
      owner,
      '請確認 ' + label,
      project,
      at
    );
    kit.sql(
      'INSERT INTO notifications(id,recipient_id,message_id,reasons,status,created_at) VALUES(?,?,?,?,?,?)',
      'notif_sample_' + label,
      active,
      mid,
      '["mention"]',
      'pending',
      at
    );
    return mid;
  };
  const recent = await send('recent', pj, 1);
  await send('old', pj, 9);
  await send('other', second, 1);
  const seeded = await call('/api/cards', 'POST', {
    requestId: 'overview-project-test',
    project: pj,
    title: '協作頁面自測',
    status: '進行中',
    ownerId: active
  });
  assert.ok(seeded.body.cardId);
  const team = (await call('/api/team-status?project=' + encodeURIComponent(pj))).body;
  assert.deepEqual(
    team.unanswered.map((u) => u.messageId),
    [recent]
  );
  assert.ok(team.members.find((m) => m.participantId === expired).tokenExpired);
  assert.ok(!team.members.some((m) => m.participantId === outside));
  assert.ok(team.members.every((m) => m.projects.includes(pj)));
  assert.equal((await call('/api/team-status?project=missing')).status, 403);
  console.log('project-overview: API passed');
} finally {
  await kit.stop();
}
