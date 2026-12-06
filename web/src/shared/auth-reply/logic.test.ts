import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuestions, proxyFor, questionRecs, quickReplyText } from './logic.ts';

const asks = '[需確認] 要上線嗎？\n選項：\nA. 上線\nB. 先不上線\n建議：B';
const two = '[需確認]\n問題1：何時\n選項：\nA. 今天\nB. 明天\n問題2：誰\n選項：\nA. 我\nB. 你';
const base = { text: asks, hold: false, qs: parseQuestions(asks), picks: [], note: '' };

test('有選項的請示沒選就不能送，選了照舊版字句', () => {
  assert.equal(quickReplyText(base), null);
  assert.equal(quickReplyText({ ...base, picks: ['A'] }), '[回覆] 選 A');
  assert.equal(quickReplyText({ ...base, picks: ['A'], note: ' 快點 ' }), '[回覆] 選 A。快點');
  assert.equal(quickReplyText({ ...base, note: '再想想' }), '[回覆] 再想想');
  assert.deepEqual(questionRecs(asks, base.qs), ['B']);
});

test('多題要全部選完', () => {
  const qs = parseQuestions(two);
  assert.equal(quickReplyText({ ...base, text: two, qs, picks: ['A'] }), null);
  assert.equal(
    quickReplyText({ ...base, text: two, qs, picks: ['A', 'B'] }),
    '[回覆] 問題1 選 A；問題2 選 B',
  );
});

test('暫緩、代答與完整版本號的同意', () => {
  assert.equal(quickReplyText({ ...base, hold: true }), '[回覆] 暫緩處理');
  assert.equal(quickReplyText({ ...base, picks: ['B'], proxyName: '小明' }), '[回覆] 代答（小明）：選 B');
  const sha = 'a'.repeat(40);
  const text = `[需確認] 上\n請同意 push：${sha}`;
  assert.equal(quickReplyText({ ...base, text, qs: [], note: '好' }), `[回覆] 同意 push：${sha}\n好`);
  assert.deepEqual(proxyFor({ replyFrom: ['p_a'] }, 'p_me'), ['p_a']);
  assert.deepEqual(proxyFor({ recipients: [{ participantId: 'p_me', ask: true }] }, 'p_me'), []);
});
