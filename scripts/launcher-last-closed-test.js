import assert from 'node:assert/strict';
import { startKit } from './browser-kit.js';

const kit = await startKit('launcher-last-closed');
try {
  const ok = r => { assert.ok(r.status < 300, JSON.stringify(r)); return r.body; };
  const owner = ok(await kit.call(null, '/api/join', 'POST', { name: 'Owner', role: 'PO' }));
  const ai = ok(await kit.call(owner.token, '/api/my-ais', 'POST', {
    projects: ['預設專案'], roleKey: 'PG', role: 'PG', name: 'Helper', duties: 't', style: 't', autonomy: 't', mustConfirm: 't', handoff: 't',
  }));
  const otp = ok(await kit.call(owner.token, '/api/launcher/otp', 'POST'));
  const pc = ok(await kit.call(null, '/api/launcher/pair', 'POST', { otp: otp.otp, name: 'PC', platform: 'win32', workspace: 'D:/test' }));
  const now = Date.now();
  const insert = (id, created, closed) => kit.sql("INSERT INTO launcher_jobs (id, owner_id, ai_id, launcher_id, agent, folder, tool, status, created_at, updated_at, setup_claimed_at, window_closed_at) VALUES (?, ?, ?, ?, 'PG', 'D:/test', 'codex', 'opened', ?, ?, ?, ?)", id, owner.participant.participantId, ai.participantId, pc.launcherId, created, created, created, closed);
  insert('ljob_old', now - 10_000, now - 5_000);
  insert('ljob_new', now - 1_000, null);
  const state = ok(await kit.call(owner.token, '/api/launcher')).ais[ai.participantId];
  assert.equal(Date.parse(state.lastClosed?.at), now - 5_000, '重啟後仍提供最後關窗時間以排除舊心跳');
  console.log('launcher-last-closed-test：全部通過');
} finally { await kit.stop(); }
