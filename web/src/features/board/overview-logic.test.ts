import assert from 'node:assert/strict';
import { test } from 'node:test';
import { overviewDays, teamSummary, type OverviewMember } from './overview-logic.ts';

test('最近 7 天由舊到新，都是當地 0 點', () => {
  const days = overviewDays(new Date(2026, 2, 3, 15, 30));
  assert.equal(days.length, 7);
  assert.deepEqual([days[0]!.getMonth(), days[0]!.getDate()], [1, 25]);
  assert.deepEqual([days[6]!.getDate(), days[6]!.getHours()], [3, 0]);
});

test('團隊摘要：狀態數量與提醒順序（卡住、沒看的訊息、可能斷線）', () => {
  const now = Date.parse('2026-05-10T12:00:00Z');
  const at = '2026-05-10T11:00:00Z';
  const member = (name: string, more: Partial<OverviewMember>): OverviewMember => ({
    participantId: name,
    name,
    memberType: 'ai',
    lastSeenAt: at,
    ...more,
  });
  const { totals, alerts } = teamSummary(
    [
      member('甲', { stale: true }),
      member('乙', { status: { state: 'blocked', at } }),
      member('丙', { isOnline: true }),
      member('丁', { disabled: true, status: { state: 'blocked', at } }),
    ],
    [
      { messageId: 'm2', participantId: '丙', since: '2026-05-10T10:00:00Z' },
      { messageId: 'm1', participantId: '丙', since: '2026-05-09T10:00:00Z' },
    ],
    now,
  );
  assert.deepEqual(totals, [
    { rank: 0, count: 1 },
    { rank: 3, count: 1 },
  ]);
  assert.deepEqual(
    alerts.map(a => [a.kind, a.member.name]),
    [
      ['blocked', '乙'],
      ['unread', '丙'],
      ['stale', '甲'],
    ],
  );
  assert.equal(alerts[1]!.kind === 'unread' && alerts[1]!.messageId, 'm1');
});
