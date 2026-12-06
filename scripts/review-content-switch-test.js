// 「送審可以傳程式內容」只剩一處可設：流程設定裡每個程式庫的「可傳程式內容」
// 1. 專案沒開流程設定：照舊看審查頁的「送審附 diff」（升級不改變既有行為）
// 2. 開了流程設定且列了這個程式庫：照程式庫自己的開關，審查頁的舊設定不再決定；關著時伺服器擋上傳 diff（DIFF_UPLOAD_OFF）
// 3. 設定頁回的 settings.diffUpload 是實際生效的值，另帶 contentFromFlow 讓畫面知道要去流程頁改
// 4. 流程裡沒列到的程式庫，退回看舊設定
// 測試資料全部由程式產生，不連正式庫。用法：node scripts/review-content-switch-test.js
import assert from 'node:assert/strict';
import { startKit } from './browser-kit.js';

const kit = await startKit('review-content-switch');
try {
  const pj = '預設專案', P = encodeURIComponent(pj);
  const owner = (await kit.call(null, '/api/join', 'POST', { name: '管理員', role: 'PO' })).body;
  const ORIGIN = 'https://github.com/example/demo', OTHER = 'https://github.com/example/other';
  const SET = `/api/projects/${P}/review-settings`, wf = `/api/projects/${P}/workflow`;
  { const rr = await kit.call(owner.token, `/api/projects/${P}/repo`, 'PUT', { items: [{ url: ORIGIN, branch: 'main', name: 'Demo', primary: true }, { url: OTHER, branch: 'main', name: 'Other', primary: false }] }); assert.equal(rr.status, 200, JSON.stringify(rr.body)); }
  assert.equal((await kit.call(owner.token, SET, 'PUT', { cards: 'code', diffUpload: true })).status, 200);
  const ai = (await kit.call(owner.token, '/api/my-ais', 'POST', { name: 'PG一號', projects: [pj], roleKey: 'PG', role: 'PG', duties: 'd', style: 's', autonomy: 'a', mustConfirm: 'm', handoff: 'h' })).body;
  const aiTok = await kit.aiToken(ai.participantId);
  const card = (await kit.call(aiTok, '/api/cards', 'POST', { project: pj, title: '內容開關卡', requestId: 'rcs1', ownerId: ai.participantId, status: '進行中' })).body.cardId;
  const V = '4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f';
  const upload = () => kit.call(aiTok, `/api/cards/${card}/review-diff?declared=review-diff&version=${V}`, 'POST', undefined);
  const settings = async () => (await kit.call(owner.token, SET)).body;
  const codeOf = r => r.body?.error?.code;

  // 1. 沒開流程設定：看舊設定
  let s = await settings();
  assert.equal(s.settings.diffUpload, true, '1 舊設定開著就是開');
  assert.equal(s.contentFromFlow, undefined, '1 沒開流程設定，沒有流程來源');
  assert.notEqual(codeOf(await upload()), 'DIFF_UPLOAD_OFF', '1 開著不會被擋');
  assert.equal((await kit.call(owner.token, SET, 'PUT', { diffUpload: false })).status, 200);
  assert.equal((await settings()).settings.diffUpload, false, '1 舊設定關著就是關');
  assert.equal(codeOf(await upload()), 'DIFF_UPLOAD_OFF', '1 關著擋上傳');
  assert.equal((await kit.call(owner.token, SET, 'PUT', { diffUpload: true })).status, 200);

  // 2. 開了流程設定：程式庫關著，舊設定開著也算關
  const base = { dependsOn: [], skipWhen: 'never', approval: { required: false, count: 1, allowAuthor: false, eligibleIds: [] } };
  const steps = [{ ...base, id: 'dev', name: '開發', action: 'develop', assignee: { kind: 'role', id: 'PG' }, completion: 'manual' }];
  const repo = (url, allowContent = false) => ({ url, canPushBranch: false, diffSource: 'local', visibility: 'lines', allowContent });
  let revision = 0;
  const saveFlow = async repositories => {
    const r = await kit.call(owner.token, wf, 'PUT', { mode: 'configured', confirmProjectName: pj, baseRevision: revision, flows: [{ id: 'main', name: '交付', cardTypes: ['工作'], isDefault: true, emergency: false, steps }], repositories });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    revision = r.body.revision ?? revision + 1;
  };
  await saveFlow([repo(ORIGIN, false), repo(OTHER)]);
  s = await settings();
  assert.equal(s.settings.diffUpload, false, '2 程式庫關著：舊設定開著也算關');
  assert.deepEqual(s.contentFromFlow, [{ url: ORIGIN, allowContent: false }, { url: OTHER, allowContent: false }], '3 畫面拿到各程式庫的開關');
  assert.equal(codeOf(await upload()), 'DIFF_UPLOAD_OFF', '2 程式庫關著擋上傳');

  // 程式庫開著：舊設定關著也算開
  await saveFlow([repo(ORIGIN, true), repo(OTHER, true)]);
  assert.equal((await kit.call(owner.token, SET, 'PUT', { diffUpload: false })).status, 200);
  assert.equal((await settings()).settings.diffUpload, true, '2 程式庫開著：舊設定關著也算開');
  assert.notEqual(codeOf(await upload()), 'DIFF_UPLOAD_OFF', '2 程式庫開著不擋');

  // 一個開一個關：兩個程式庫都要開才算開（只要有一個不能傳，就不傳）
  await saveFlow([repo(ORIGIN, true), repo(OTHER, false)]);
  assert.equal((await settings()).settings.diffUpload, false, '2 有一個程式庫關著就不傳整份內容');
  assert.equal(codeOf(await upload()), 'DIFF_UPLOAD_OFF', '2 有一個程式庫關著擋上傳');

  // 4. 流程裡沒列到的程式庫：退回舊設定（舊設定現在是關）
  await saveFlow([repo(ORIGIN, true)]);
  assert.equal((await settings()).settings.diffUpload, false, '4 沒列到的程式庫退回舊設定（關）');
  assert.equal((await kit.call(owner.token, SET, 'PUT', { diffUpload: true })).status, 200);
  assert.equal((await settings()).settings.diffUpload, true, '4 舊設定開，沒列到的程式庫跟著開');
  console.log('review-content-switch-test：全部通過（沒開流程設定看舊設定、程式庫自己的開關優先、兩個程式庫都開才傳、沒列到的退回舊設定）');
} finally {
  await kit.stop();
}
