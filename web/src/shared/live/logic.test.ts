import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CARD_SYNC_OTHER_MS,
  CARD_SYNC_WORK_MS,
  IDLE_THRESHOLD_MS,
  POLL_BACKGROUND_MS,
  POLL_ERROR_MS,
  POLL_FOREGROUND_MS,
  SLOW_POLL_ACTIVE_MS,
  SLOW_POLL_IDLE_MS,
  isMessageStructureEvent,
  mergeMessages,
  nextConnBanner,
  nextPollDelay,
  parseSseBuffer,
  shouldSlowPoll,
  shouldSyncCards,
} from './logic.ts';

test('nextPollDelay 依規範 3.4：前景 15 秒、背景或 SSE 60 秒、失敗 5 秒', () => {
  assert.equal(nextPollDelay({ ok: true, hidden: false, sseOn: false }), POLL_FOREGROUND_MS);
  assert.equal(nextPollDelay({ ok: true, hidden: true, sseOn: false }), POLL_BACKGROUND_MS);
  assert.equal(nextPollDelay({ ok: true, hidden: false, sseOn: true }), POLL_BACKGROUND_MS);
  assert.equal(nextPollDelay({ ok: false, hidden: false, sseOn: true }), POLL_ERROR_MS);
  assert.equal(nextPollDelay({ ok: false, hidden: true, sseOn: false }), POLL_ERROR_MS);
});

test('shouldSlowPoll 前景活躍 30 秒、閒置超過 2 分鐘改 5 分鐘、背景不跑', () => {
  const t0 = 1_000_000;
  assert.equal(
    shouldSlowPoll({ hidden: true, now: t0 + SLOW_POLL_IDLE_MS + 1, lastSlowPoll: t0, lastInput: t0 }),
    false,
  );
  assert.equal(
    shouldSlowPoll({ hidden: false, now: t0 + SLOW_POLL_ACTIVE_MS + 1, lastSlowPoll: t0, lastInput: t0 }),
    true,
  );
  assert.equal(
    shouldSlowPoll({
      hidden: false,
      now: t0 + IDLE_THRESHOLD_MS + 10_000,
      lastSlowPoll: t0 + IDLE_THRESHOLD_MS,
      lastInput: t0,
    }),
    false,
  );
  assert.equal(
    shouldSlowPoll({
      hidden: false,
      now: t0 + SLOW_POLL_IDLE_MS + 1,
      lastSlowPoll: t0,
      lastInput: t0,
    }),
    true,
  );
});

test('shouldSyncCards 工作頁 30 秒、其他頁 90 秒、未載入或背景不跑', () => {
  const t0 = 500_000;
  assert.equal(
    shouldSyncCards({ hidden: false, loaded: false, now: t0 + 999_999, lastSync: t0, onWorkPage: true }),
    false,
  );
  assert.equal(
    shouldSyncCards({
      hidden: false,
      loaded: true,
      now: t0 + CARD_SYNC_WORK_MS + 1,
      lastSync: t0,
      onWorkPage: true,
    }),
    true,
  );
  assert.equal(
    shouldSyncCards({
      hidden: false,
      loaded: true,
      now: t0 + CARD_SYNC_WORK_MS + 1,
      lastSync: t0,
      onWorkPage: false,
    }),
    false,
  );
  assert.equal(
    shouldSyncCards({
      hidden: false,
      loaded: true,
      now: t0 + CARD_SYNC_OTHER_MS + 1,
      lastSync: t0,
      onWorkPage: false,
    }),
    true,
  );
});

test('nextConnBanner 連續失敗 2 次才顯示橫幅，成功立即歸零收起', () => {
  assert.deepEqual(nextConnBanner(0, false), { fails: 1, down: false });
  assert.deepEqual(nextConnBanner(1, false), { fails: 2, down: true });
  assert.deepEqual(nextConnBanner(2, true), { fails: 0, down: false });
});

test('parseSseBuffer 正確切分事件、略過 hello/bye 並保留不完整尾段', () => {
  const raw =
    'event: hello\ndata: {}\n\nevent: message\ndata: {"id":"m1"}\n\nevent: card\ndata: {"id":"PLAT-1"}\n\nevent: dm\ndata: {"part';
  const { events, rest } = parseSseBuffer(raw);
  assert.deepEqual(events, [
    { kind: 'message', raw: '{"id":"m1"}' },
    { kind: 'card', raw: '{"id":"PLAT-1"}' },
  ]);
  assert.equal(rest, 'event: dm\ndata: {"part');
  assert.equal(isMessageStructureEvent('message_deleted'), true);
  assert.equal(isMessageStructureEvent('message'), false);
});

test('mergeMessages 增量合併去重且保留既有順序', () => {
  const s1 = mergeMessages(
    undefined,
    [
      { messageId: 'm1', text: '一' },
      { messageId: 'm2', text: '二' },
    ],
    'cur_2',
    100,
  );
  const s2 = mergeMessages(
    s1,
    [
      { messageId: 'm2', text: '二（更新）' },
      { messageId: 'm3', text: '三' },
    ],
    'cur_3',
    200,
  );
  assert.deepEqual(
    s2.items.map(m => [m.messageId, m.text]),
    [
      ['m1', '一'],
      ['m2', '二（更新）'],
      ['m3', '三'],
    ],
  );
  assert.equal(s2.nextCursor, 'cur_3');
  assert.equal(s2.lastMessageAt, 200);
});
