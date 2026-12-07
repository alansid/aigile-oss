import assert from 'node:assert/strict';
import { test } from 'node:test';
import { counts, defaultOpen, meterGreen, patchRows } from './change-patch.ts';

const lines = ['@@ -1,3 +1,3 @@', ' keep', '-old1', '-old2', '+new1', ' tail'];

test('單欄：行號、增刪標記與 hunk 標頭', () => {
  const rows = patchRows(lines, false);
  assert.equal(rows[0]!.kind, 'hunk');
  assert.deepEqual(
    rows.slice(1).map(r => (r.kind === 'unified' ? [r.type, r.oldNo, r.newNo, r.sign] : null)),
    [
      ['context', 1, 1, ' '],
      ['del', 2, undefined, '-'],
      ['del', 3, undefined, '-'],
      ['add', undefined, 2, '+'],
      ['context', 4, 3, ' '],
    ],
  );
});

test('左右對照：刪除與新增配成同一列，多的一側留白', () => {
  const rows = patchRows(lines, true).filter(r => r.kind === 'split');
  assert.equal(rows.length, 4);
  const pair = rows[1]!;
  assert.ok(pair.kind === 'split' && pair.left?.text === 'old1' && pair.right?.text === 'new1');
  const lone = rows[2]!;
  assert.ok(lone.kind === 'split' && lone.left?.text === 'old2' && lone.right === null);
});

test('hunk 之前的行與二進位標頭略過；增刪比例與預設展開', () => {
  assert.equal(patchRows(['diff --git a b', '+x'], false).length, 0);
  assert.equal(meterGreen({ added: 4, removed: 1 }), 4);
  assert.equal(meterGreen({}), 0);
  assert.equal(defaultOpen('package-lock.json'), false);
  assert.equal(defaultOpen('src/a.js'), true);
  const c = counts([{ added: 5, removed: 0, status: 'A' }]);
  assert.equal(c.showRemoved, false);
  assert.equal(counts([{ added: 5, removed: 0, status: 'M' }]).showRemoved, true);
});
