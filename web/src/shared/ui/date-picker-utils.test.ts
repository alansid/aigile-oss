import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addDaysYmd,
  buildMonthGrid,
  daysBetweenInclusive,
  formatShortDateTime,
  formatShortRange,
  getDelegationPresets,
  getPastPresets,
  joinDateTime,
  matchPastPreset,
  normalizeTime,
  splitDateTime,
} from './date-picker-utils.ts';

const NOW = new Date(2026, 11, 10, 10, 30, 0); // 2026-12-10 10:30 (Thu)

test('buildMonthGrid starts on Monday and has 42 cells', () => {
  const grid = buildMonthGrid(2026, 11); // Dec 2026: Dec 1 is Tue -> Mon is Nov 30
  assert.equal(grid.length, 42);
  assert.equal(grid[0]!.ymd, '2026-11-30');
  assert.equal(grid[0]!.inMonth, false);
  assert.equal(grid[1]!.ymd, '2026-12-01');
  assert.equal(grid[1]!.inMonth, true);
  assert.equal(grid[31]!.ymd, '2026-12-31');
});

test('past presets & matching work for 2026-12-10', () => {
  const presets = getPastPresets(NOW);
  assert.equal(presets.find(p => p.key === 'today')?.from, '2026-12-10');
  assert.equal(presets.find(p => p.key === 'yesterday')?.from, '2026-12-09');
  assert.equal(presets.find(p => p.key === '7d')?.from, '2026-12-04');
  assert.equal(presets.find(p => p.key === '30d')?.from, '2026-11-11');
  assert.equal(presets.find(p => p.key === 'month')?.from, '2026-12-01');
  assert.equal(matchPastPreset('2026-12-04', '2026-12-10', NOW)?.key, '7d');
  assert.equal(daysBetweenInclusive('2026-12-04', '2026-12-10'), 7);
});

test('delegation presets compute 18:00 and disable past ones', () => {
  const morning = getDelegationPresets(NOW);
  assert.equal(morning[0]!.value, '2026-12-10T18:00');
  assert.equal(morning[0]!.disabled, false);
  assert.equal(morning[1]!.value, '2026-12-11T18:00');
  assert.equal(morning[2]!.value, '2026-12-11T18:00');

  const late = getDelegationPresets(new Date(2026, 11, 10, 19, 0, 0));
  assert.equal(late[0]!.disabled, true);
  assert.equal(late[1]!.disabled, false);
});

test('short formatting covers zh/en, cross-year, preset, and time', () => {
  assert.equal(formatShortDateTime('2026-12-10', 'zh', false, NOW), '12/10（四）');
  assert.equal(formatShortDateTime('2026-12-10T14:30', 'zh', true, NOW), '12/10 14:30');
  assert.equal(formatShortDateTime('2026-12-10T14:30', 'en', true, NOW), 'Dec 10, 14:30');
  assert.equal(formatShortRange('2026-12-01', '2026-12-09', 'zh', false, NOW), '12/1～12/9');
  assert.equal(
    formatShortRange('2026-12-04', '2026-12-10', 'zh', false, NOW, { includePresetLabel: true }),
    '最近 7 天（12/4～12/10）',
  );
  assert.equal(formatShortRange('2025-12-28', '2026-01-03', 'zh', false, NOW), '2025/12/28～2026/1/3');
  assert.equal(
    formatShortRange('2026-12-01T09:00', '2026-12-09T18:30', 'zh', true, NOW),
    '12/1 09:00～12/9 18:30',
  );
  assert.equal(addDaysYmd('2026-12-31', 1), '2027-01-01');
  assert.deepEqual(splitDateTime('2026-12-06T15:30'), { date: '2026-12-06', time: '15:30' });
  assert.equal(joinDateTime('2026-12-06', normalizeTime('9:05', '00:00')), '2026-12-06T09:05');
});
