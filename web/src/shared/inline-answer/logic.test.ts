import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Participant } from '../api/types.ts';
import {
  computeCardRecipients,
  decisionOptionsOf,
  isInlineFilled,
  recommendedOptionIndex,
  shouldEnterSend,
} from './logic.ts';

const members: Participant[] = [
  { participantId: 'p_me', name: '昱志', memberType: 'human' },
  { participantId: 'p_ai', name: 'BM3C', memberType: 'ai' },
  { participantId: 'p_po', name: 'claude-PO', memberType: 'ai' },
  { participantId: 'p_qa', name: '平台QA', memberType: 'ai' },
];

test('isInlineFilled 依 need 規則判斷文字與附圖', () => {
  assert.equal(isInlineFilled('', 0, false), true);
  assert.equal(isInlineFilled('   ', 1, false), false);
  assert.equal(isInlineFilled('   ', 1, true), true);
  assert.equal(isInlineFilled('   ', 2, true), false);
  assert.equal(isInlineFilled('原因', 2, false), true);
});

test('recommendedOptionIndex 精確對應建議選項，避免短字串被長字串包住誤判', () => {
  assert.equal(recommendedOptionIndex('建議先不上線', ['上線', '先不上線']), 1);
  assert.equal(recommendedOptionIndex('方案 A：走開源版', ['方案 A', '方案 B']), 0);
  assert.equal(recommendedOptionIndex('兩個都可以', ['方案 A', '方案 B']), -1);
  assert.deepEqual(decisionOptionsOf(undefined), ['同意']);
});

test('computeCardRecipients 合併 @、負責人、等誰並排除自己與已移除者', () => {
  const list = computeCardRecipients({
    card: {
      owner: { participantId: 'p_ai', name: 'BM3C' },
      waitFor: { participantId: 'p_me', name: '昱志' },
      createdBy: { participantId: 'p_po', name: 'claude-PO' },
    },
    draft: '請 @平台QA 一起看',
    members,
    meId: 'p_me',
  });
  assert.deepEqual(
    list.map(r => [r.id, r.why]),
    [
      ['p_qa', '你 @ 的'],
      ['p_ai', '負責人'],
    ],
  );

  const afterRemove = computeCardRecipients({
    card: {
      owner: { participantId: 'p_ai', name: 'BM3C' },
      waitFor: null,
      createdBy: { participantId: 'p_po', name: 'claude-PO' },
    },
    draft: '',
    members,
    meId: 'p_me',
    removedIds: new Set(['p_ai']),
  });
  assert.equal(afterRemove.length, 0);
});

test('shouldEnterSend 正確處理 IME 組字中、Shift+Enter、Ctrl+Enter 與手機版', () => {
  const base = {
    key: 'Enter',
    isComposing: false,
    keyCode: 13,
    defaultPrevented: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    enterSends: true,
    isDesktop: true,
  };
  assert.equal(shouldEnterSend(base), true);
  assert.equal(shouldEnterSend({ ...base, isComposing: true }), false);
  assert.equal(shouldEnterSend({ ...base, keyCode: 229 }), false);
  assert.equal(shouldEnterSend({ ...base, shiftKey: true }), false);
  assert.equal(shouldEnterSend({ ...base, isDesktop: false }), false);
  assert.equal(shouldEnterSend({ ...base, isDesktop: false, ctrlKey: true }), true);
});
