import './test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/core.js';
import { dbStorage } from '../src/storage-db.js';
import { openTestDb } from './test-db.js';
import { appCaller } from './test-call.js';
import { adminSession } from './test-admin.js';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'aigile-audit-log-'));
const db = await openTestDb(path.join(temp, 'audit.db'));
const app = createApp({ db, storage: dbStorage(db), docText: '', config: { openJoin: '1', rateLimitPerMin: '100000' } });
const call = appCaller(app);
const ok = (result, status = 200) => {
  assert.equal(result.status, status, JSON.stringify(result.body));
  return result.body;
};

try {
  const owner = ok(await call(null, '/api/join', 'POST', { name: '稽核管理員' }), 201);
  const member = ok(await call(null, '/api/join', 'POST', { name: '一般成員' }), 201);
  const admin = await adminSession(call, owner.token);
  const ownerId = owner.participant.participantId;
  const target = ok(await call(null, '/api/join', 'POST', { name: 'AuditTarget' }), 201);
  const targetId = target.participant.participantId;
  const rolePath = '/api/participants/' + targetId + '/workspace-role';
  const auditPath = '/api/audit-log?action=workspace.admin_role&actorId=' + ownerId;

  ok(await call(admin.token, rolePath, 'PUT', { role: 'admin' }));
  const first = ok(await call(admin.token, auditPath + '&limit=10'));
  assert.deepEqual(first.items.map(({ actorId, targetId, project, detail }) => ({ actorId, targetId, project, detail })), [
    { actorId: ownerId, targetId, project: null,
      detail: { role: 'admin' } },
  ]);
  assert.ok(!Number.isNaN(Date.parse(first.items[0].at)));

  ok(await call(admin.token, rolePath, 'PUT', { role: 'admin' }));
  assert.equal(ok(await call(admin.token, auditPath + '&limit=10')).items.length, 1, 'same setting does not add another audit event');
  ok(await call(admin.token, rolePath, 'PUT', { role: 'member' }));
  const page = ok(await call(admin.token, auditPath + '&limit=1'));
  assert.equal(page.items[0].detail.role, 'member');
  assert.equal(page.nextBefore, page.items[0].id);
  const next = ok(await call(admin.token, auditPath + '&limit=1&before=' + page.nextBefore));
  assert.deepEqual(next.items.map(item => item.id), [first.items[0].id]);

  assert.equal((await call(member.token, '/api/audit-log')).status, 403, 'ordinary members cannot read the administrative audit');
  assert.equal((await call(null, '/api/audit-log')).status, 401, 'anonymous callers cannot read the administrative audit');
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.equal((await call(admin.token, '/api/audit-log', method, {})).status, 404, `${method} collection is absent`);
    assert.equal((await call(admin.token, '/api/audit-log/1', method, {})).status, 404, `${method} item is absent`);
  }
  assert.equal(ok(await call(admin.token, auditPath + '&limit=10')).items.length, 2, 'audit events remain append-only');
  console.log('audit-log-test: workspace role events, no-op suppression, filters, paging and append-only access passed');
} finally {
  await db.close();
  fs.rmSync(temp, { recursive: true, force: true });
}
