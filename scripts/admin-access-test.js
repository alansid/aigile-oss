// 管理員設定背後的權限：非管理員（含專案負責人）打管理 API 一律擋；文件稽核可以只看自己的
// 畫面在 web/e2e/settings-regression.spec.ts、admin-directory.spec.ts。用法：node scripts/admin-access-test.js
import assert from 'node:assert/strict';
import { startKit } from './browser-kit.js';

const kit = await startKit('admacc');
try {
  const { call } = kit;
  const liu = await kit.deviceJoin('林志明', 'admacc-owner', { role: 'PO' });
  const wang = (await call(null, '/api/join', 'POST', { name: '王小明', role: 'UX' })).body;
  const id = wang.participant.participantId;
  assert.equal((await call(liu.token, `/api/participants/${id}/projects`, 'PUT', { projects: ['預設專案'] })).status, 200);
  assert.equal((await call(liu.token, '/api/members/matrix', 'PUT', { changes: [{ id, leaderOf: ['預設專案'] }] })).status, 200, 'wang 當預設專案 leader');

  for (const [url, method, body] of [['/api/invites', 'GET'], ['/api/group', 'PUT', { name: 'x' }], ['/api/group/settings', 'GET'], ['/api/project-deletions', 'GET'], ['/api/participants/disabled', 'GET'], ['/api/admin/backup/status', 'GET']])
    assert.equal((await call(wang.token, url, method, body)).status, 403, `非管理員打 ${method} ${url}`);

  assert.equal((await call(liu.token, '/api/files/audit?scope=mine')).body.scope, 'mine', '管理員帶 scope=mine 只看自己的');
  assert.equal((await call(liu.token, '/api/files/audit')).body.scope, 'all', '管理員不帶是全站');
  assert.equal((await call(wang.token, '/api/files/audit')).body.scope, 'mine', '一般人只看自己的');
  console.log('admin-access-test：全部通過');
} finally {
  await kit.stop();
}
