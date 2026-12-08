import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveFilter, matches } from './find.ts';

test('切到單一專案時，不套用看不到的舊專案與角色篩選', () => {
  const remembered = { role: '品質', proj: '甲專案' };
  const current = liveFilter(remembered, ['程式開發'], null);
  assert.deepEqual(current, { role: '', proj: '' });
  assert.equal(matches({ name: '乙助手', role: '程式開發', projects: ['乙專案'] }, '', current), true);
  assert.deepEqual(remembered, { role: '品質', proj: '甲專案' }, '切換專案不抹除已記住的條件');
  assert.deepEqual(liveFilter(remembered, ['品質', '程式開發'], ['甲專案', '乙專案']), remembered);
});
