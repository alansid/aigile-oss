import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Card, CardFlowSummary } from '../../../shared/cards/types.ts';
import { cardWho } from './card-who.ts';

const me = { participantId: 'me', name: '昱志' };
const ai = { participantId: 'ai', name: '助手' };
const zh = { meId: 'me', nameOf: (p: { name: string }) => p.name, L: (z: string) => z };
const en = { ...zh, L: (_: string, e: string) => e };
const card = (over: Partial<Card>): Card => ({
  cardId: 'A',
  project: '甲',
  title: 't',
  type: '工作',
  status: '進行中',
  version: 1,
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...over,
});
const flow = (over: Partial<CardFlowSummary>) => card({ flow: over as CardFlowSummary, owner: ai });

test('沒開流程：卡住、等驗收、等回覆、前置卡、沒人接', () => {
  assert.deepEqual(cardWho(card({ status: '受阻', waitFor: me, blocker: '缺金鑰' }), zh), {
    p: undefined,
    cls: 'bad',
    text: '卡住：等你，缺金鑰',
  });
  assert.equal(cardWho(card({ status: '待確認', waitFor: me }), zh).text, '等你驗收');
  assert.equal(cardWho(card({ status: '待確認', owner: ai }), en).text, '助手: review');
  assert.equal(cardWho(card({ waitFor: ai }), zh).text, '等 助手');
  assert.equal(cardWho(card({ linkSum: { waiting: ['B', 'C'] } }), zh).text, '等 2 張卡做完');
  assert.equal(cardWho(card({}), zh).text, '還沒有人接');
});

test('開了流程：步驟名＋等誰做什麼', () => {
  const mine = cardWho(flow({ kind: 'wait', act: 'review', stepName: '審查', waits: [me] }), zh);
  assert.equal(mine.text, '審查：你在做');
  assert.equal(cardWho(flow({ kind: 'approve', act: 'review', waits: [me] }), zh).cls, 'me');
  assert.equal(cardWho(flow({ kind: 'approve', act: 'review', waits: [ai] }), zh).text, '等 @助手 審查');
  assert.equal(
    cardWho(flow({ kind: 'approve', act: 'review', waits: [ai] }), en).text,
    'waiting for @助手 to review',
  );
  assert.equal(cardWho(flow({ kind: 'paused' }), zh).cls, 'paused');
  assert.equal(
    cardWho(flow({ kind: 'redo', round: 2, max: 3, waits: [ai] }), zh).text,
    '@助手 重做（退回第 2 次，最多 3 次）',
  );
  assert.equal(cardWho(flow({ kind: 'held', reason: '等上游' }), zh).text, '先擋著（等上游）');
});
