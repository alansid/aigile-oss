import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  credentialError,
  filterSkills,
  formatCountdownMmSs,
  partitionTeamMembers,
  teamAlerts,
  teamRank,
} from './logic.ts';
import type { SkillItem, TeamMemberStatus } from './types.ts';

test('teamRank 與 partitionTeamMembers 正確排序並區分 14 天未上線成員', () => {
  const now = Date.parse('2026-12-05T12:00:00Z');
  const members: TeamMemberStatus[] = [
    {
      participantId: 'p1',
      name: '小美',
      memberType: 'human',
      isOnline: true,
      lastSeenAt: '2026-12-05T11:50:00Z',
    },
    {
      participantId: 'p2',
      name: 'AI卡住',
      memberType: 'ai',
      status: { state: 'blocked', cardId: 'PLAT-1' },
      lastSeenAt: '2026-12-05T11:59:00Z',
    },
    {
      participantId: 'p3',
      name: 'AI在做',
      memberType: 'ai',
      status: { state: 'working', cardId: 'PLAT-2', at: '2026-12-05T11:55:00Z' },
      lastSeenAt: '2026-12-05T11:55:00Z',
    },
    {
      participantId: 'p4',
      name: '舊成員',
      memberType: 'human',
      lastSeenAt: '2026-11-01T00:00:00Z',
    },
  ];

  assert.equal(teamRank(members[1]!, now), 0);
  assert.equal(teamRank(members[2]!, now), 2);
  const { active, inactive } = partitionTeamMembers(members, now);
  assert.deepEqual(
    active.map(m => m.participantId),
    ['p2', 'p3', 'p1'],
  );
  assert.deepEqual(
    inactive.map(m => m.participantId),
    ['p4'],
  );
});

test('filterSkills 排除 removed 並依專案與關鍵字過濾', () => {
  const items: SkillItem[] = [
    {
      skillId: 'sk1',
      name: 'pg-rules',
      description: '開發規則',
      project: 'p1',
      version: 1,
      status: 'published',
      uploadedAt: '2026-12-05T00:00:00Z',
      uploadedBy: { participantId: 'u1', name: 'A' },
    },
    {
      skillId: 'sk2',
      name: 'old-skill',
      description: '移除',
      project: 'p1',
      version: 1,
      status: 'removed',
      uploadedAt: '2026-12-05T00:00:00Z',
      uploadedBy: { participantId: 'u1', name: 'A' },
    },
  ];
  assert.equal(filterSkills(items, 'p1', '規則').length, 1);
  assert.equal(filterSkills(items, 'p2', '').length, 0);
  assert.equal(formatCountdownMmSs(125_000), '02:05');
});

test('teamAlerts：卡住、沒看的 @、可能斷線依序列出，超過 7 天不列', () => {
  const now = Date.parse('2026-12-05T00:00:00Z');
  const at = '2026-12-04T00:00:00Z';
  const old = '2026-11-01T00:00:00Z';
  const member = (participantId: string, extra = {}) => ({
    participantId,
    name: participantId,
    memberType: 'ai' as const,
    ...extra,
  });
  const alerts = teamAlerts(
    [
      member('stale', { stale: true, lastSeenAt: at }),
      member('gone', { stale: true, lastSeenAt: old }),
      member('unread'),
      member('stuck', { status: { state: 'blocked', at } }),
      member('stuck-long-ago', { status: { state: 'blocked', at: old } }),
    ],
    [
      { messageId: 'b', participantId: 'unread', name: 'unread', since: at },
      { messageId: 'a', participantId: 'unread', name: 'unread', since: old },
    ],
    now,
  );
  assert.deepEqual(
    alerts.map(a => [a.kind, a.member.participantId]),
    [
      ['blocked', 'stuck'],
      ['unread', 'unread'],
      ['stale', 'stale'],
    ],
  );
  const unread = alerts[1]!;
  assert.deepEqual(unread.kind === 'unread' && [unread.count, unread.messageId], [2, 'a']);
});

test('credentialError：帳號格式、密碼長度、兩次一致；不改密碼只看帳號', () => {
  assert.equal(credentialError('ab', null, ''), 'username');
  assert.equal(credentialError('amy.wang', null, ''), null);
  assert.equal(credentialError('amy.wang', 'short', 'short'), 'short');
  assert.equal(credentialError('amy.wang', 'long-enough', 'other-value'), 'mismatch');
  assert.equal(credentialError('amy.wang', 'long-enough', 'long-enough'), null);
});
