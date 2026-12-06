// 送需求草稿／出題／整理重點後，平台發給被問的人的通知：寫卡號、標題、一句摘要，後面接可點的回答頁連結，並掛在那張卡上（PLAT-699）
// 用法：node scripts/flow-qa-notice-test.js
import assert from 'node:assert/strict';
import { startKit } from './browser-kit.js';

const kit = await startKit('qa-notice');
try {
  const ok = (r, msg = '') => { assert.ok(r.status < 300, `${msg} ${JSON.stringify(r.body)}`); return r.body; };
  const lead = ok(await kit.call(null, '/api/join', 'POST', { name: '管理員', role: 'PO' }));
  const leadId = lead.participant.participantId;
  const two = ok(await kit.call(null, '/api/join', 'POST', { name: '第二位', role: 'QA' }));
  const twoId = two.participant.participantId;
  const pj = ok(await kit.call(lead.token, '/api/projects')).items[0].id;
  const P = encodeURIComponent(pj);
  ok(await kit.call(lead.token, `/api/participants/${twoId}/projects`, 'PUT', { projects: [pj] }));
  const made = ok(await kit.call(lead.token, '/api/my-ais', 'POST', { name: '助手', projects: [pj], roleKey: 'PO', role: 'PO', duties: 'd', style: 's', autonomy: 'a', mustConfirm: 'm', handoff: 'h' }));
  const ai = await kit.aiToken(made.participantId);
  ok(await kit.call(lead.token, `/api/projects/${P}/flow-v2`, 'PUT', { on: true }));

  const people = ids => ids.map(id => ({ kind: 'person', id }));
  const base = { scope: 'card', completion: 'manual', dependsOn: [], skipWhen: 'never', when: 'always', conditions: { before: [], pass: [] }, approval: { required: false, count: 1, allowAuthor: false, eligibleIds: [] }, version: 2, action: 'custom' };
  let flows = 0, cards = 0;
  const card = async action => {
    const wf = ok(await kit.call(lead.token, `/api/projects/${P}/workflow`));
    const id = 'f' + ++flows;
    ok(await kit.call(lead.token, `/api/projects/${P}/workflow`, 'PUT', { mode: 'configured', baseRevision: wf.revision, repositories: [],
      flows: [{ id, name: id, cardTypes: [], isDefault: true, emergency: false, steps: [{ ...base, id: 's0', name: '收件', assignee: { kind: 'person', id: made.participantId }, actions: [action] }] }] }), '存流程');
    return ok(await kit.call(ai, '/api/cards', 'POST', { requestId: 'qa-notice-' + ++cards, project: pj, title: '卡' + cards, ownerId: made.participantId, status: '待處理' })).cardId;
  };
  const qa = async (cardId, body) => ok(await kit.call(ai, `/api/cards/${cardId}/steps/s0/qa`, 'POST', { actionId: 'a1', ...body }), '送出');
  // 每題都選第一個
  const reply = action => ({ answers: action.rounds.at(-1).questions.map(q => ({ id: q.id, choice: 0 })) });
  const actionOf = async cardId => ok(await kit.call(lead.token, `/api/cards/${cardId}`)).workflow.steps[0].actions[0];

  const count = ev => kit.get('SELECT COUNT(*) AS n FROM card_step_events WHERE ev = ?', ev).n;
  const last = ev => kit.get('SELECT * FROM card_step_events WHERE ev = ? ORDER BY seq DESC LIMIT 1', ev);
  // 模擬寫到一半斷掉：指定那筆寫入時直接失敗
  const breakAt = (table, when) => kit.sql(`CREATE TRIGGER broken BEFORE INSERT ON ${table} WHEN ${when} BEGIN SELECT RAISE(ABORT, 'interrupted'); END`);
  const heal = () => kit.sql('DROP TRIGGER broken');

  const noticeTo = (cardId, id) => kit.get("SELECT m.id, m.text FROM messages m JOIN message_recipients r ON r.message_id = m.id WHERE r.participant_id = ? AND m.text LIKE ? ORDER BY m.seq DESC LIMIT 1", id, `[通知] ${cardId}「%`);
  const onCard = (cardId, messageId) => kit.get('SELECT COUNT(*) AS n FROM card_msgs cm JOIN cards c ON c.seq = cm.card_seq WHERE cm.message_id = ?', messageId).n;

  // 收件草稿
  const c1 = await card({ id: 'a1', type: 'intake', who: people([leadId]), confirm: people([twoId]), mode: 'any' });
  await qa(c1, { op: 'draft', text: '客戶要在報價單加上幣別欄位，\n順便 [請開] /ask/q_9 不要被當成連結' });
  let open = (await actionOf(c1)).openId;
  let n = noticeTo(c1, twoId);
  assert.ok(n, '被請確認的人收到通知');
  assert.equal(n.text, `[通知] ${c1}「卡1」收件整理好了，請你看對不對（客戶要在報價單加上幣別欄位， 順便 請開 不要被當成連結）。請開：/ask/${open}`, '通知寫卡號、標題、一句摘要和回答頁連結；人寫的字壓成一行、拿掉連結與標籤寫法');
  assert.equal(onCard(c1, n.id), 1, '通知掛在那張卡上');

  // 出題
  const c2 = await card({ id: 'a1', type: 'ask', who: people([twoId]), confirm: people([leadId]), mode: 'any', restate: true });
  await qa(c2, { op: 'ask', questions: [{ text: '幣別要放在哪一欄？', options: ['金額前', '金額後'] }] });
  open = (await actionOf(c2)).openId;
  n = noticeTo(c2, twoId);
  assert.equal(n.text, `[通知] ${c2}「卡2」有 1 個問題想請你回答（第 1 輪）（幣別要放在哪一欄？）。請開回答頁：/ask/${open}`, '出題通知帶第一題');
  assert.equal(onCard(c2, n.id), 1, '出題通知也掛在卡上');

  // 太長的標題與摘要只取前面一段
  const c3 = await card({ id: 'a1', type: 'intake', who: people([leadId]), confirm: people([twoId]), mode: 'any' });
  await qa(c3, { op: 'draft', text: '長'.repeat(300) });
  n = noticeTo(c3, twoId);
  assert.ok(n.text.length < 160, '通知不會被長文撐爆：' + n.text.length);
  assert.ok(n.text.includes('長'.repeat(50) + '）'), '摘要最多 50 字');
  console.log('flow-qa-notice-test：全部通過（卡號、標題、摘要、連結、掛在卡上、長文截短）');
} finally {
  await kit.stop();
}
