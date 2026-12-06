import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeChips, readSaved, timeLabel, writeSaved } from './filter-text.ts';
import { EMPTY_FILTERS } from './logic.ts';

const words = { t: (k: string) => k, L: (zh: string) => zh };

test('以前存的篩選換成新的欄與類型；清空就拿掉那個專案', () => {
  const raw = JSON.stringify({ 甲: { types: ['阻塞', '人類紀錄'], sts: ['待整理', '受阻'], time: 'x' } });
  const saved = readSaved(raw, '甲');
  assert.deepEqual(saved.types, ['工作']);
  assert.deepEqual(saved.sts, ['待處理', '受阻']);
  assert.equal(saved.time, '');
  assert.equal(writeSaved(raw, '甲', readSaved(null, '甲')), '{}');
  assert.deepEqual(readSaved('壞掉', '甲').owners, []);
});

test('已套用標籤：一欄一個、超過三個寫 +N、自訂沒填日期不算', () => {
  const f = { ...EMPTY_FILTERS, owners: ['a', 'b', 'c', 'd'], time: 'custom' };
  const same = (s: string) => s;
  const chips = activeChips(f, { owner: same, status: same, type: same }, words);
  assert.deepEqual(
    chips.map(c => [c.key, c.value, c.count]),
    [['owner', 'a、b、c +1', 4]],
  );
  const range = { time: 'custom', dateFrom: '2026-12-01', dateTo: '2026-12-03' };
  assert.equal(timeLabel(range, words), '12/1～12/3');
});
