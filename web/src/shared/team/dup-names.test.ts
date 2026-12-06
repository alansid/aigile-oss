import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dupNameSet, isDupIn, nameKey } from './dup-names.ts';

test('dupNameSet 只在同畫面 >= 2 位未停用同名成員時加短代碼', () => {
  const list = [
    { name: '小明', shortCode: 'ab12', memberType: 'human', status: 'active' },
    { name: ' 小明 ', shortCode: 'cd34', memberType: 'ai', status: 'active' },
    { name: '小華', shortCode: 'ef56', memberType: 'human', status: 'active' },
    { name: '小華', shortCode: 'gh78', memberType: 'human', status: 'disabled' },
    { name: '全體', shortCode: 'all1', memberType: 'all', status: 'active' },
    { name: '全體', shortCode: 'all2', memberType: 'human', status: 'active' },
  ];
  const dups = dupNameSet(list);
  assert.equal(nameKey(' 小明 '), '小明');
  assert.equal(isDupIn(list[0], dups), true);
  assert.equal(isDupIn(list[1], dups), true);
  assert.equal(isDupIn(list[2], dups), false);
  assert.equal(isDupIn(list[4], dups), false);
  assert.equal(isDupIn(list[5], dups), false);
});
