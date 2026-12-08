import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  aiParts,
  extractCardIds,
  filterMessages,
  grantAsks,
  grantHead,
  grantLabelPair,
  grantLine,
  parseGitAuth,
  parseMessageTag,
  rangeBounds,
  resolveMentionTargets,
} from './logic.ts';
import { splitMentions } from './mention-segments.ts';

describe('messages logic', () => {
  it('parses message tags and card IDs', () => {
    assert.equal(parseMessageTag('[需確認] 請問 PLAT-683 要送嗎？'), '需確認');
    assert.equal(parseMessageTag('一般訊息'), '');
    assert.deepEqual(extractCardIds('相關卡 PLAT-683 與 PLAT-678。'), ['PLAT-683', 'PLAT-678']);
  });

  it('distinguishes commit and push authorization requests', () => {
    const sha = 'a'.repeat(40);
    const c = parseGitAuth(`請同意 commit（基底 ${sha}，不要 push）`);
    assert.equal(c.commitAsk, true);
    assert.equal(c.pushAsk, false);

    const p = parseGitAuth(`請同意 push ${sha}`);
    assert.equal(p.pushAsk, true);
    assert.deepEqual(p.shas, [sha]);
  });

  it('filters messages by project, scope, tag, and keyword', () => {
    const items = [
      {
        messageId: 'm1',
        project: 'p1',
        text: '[需確認] hello world',
        author: { participantId: 'u2', name: 'Bob' },
        recipients: [{ participantId: 'u1' }],
      },
      {
        messageId: 'm2',
        project: 'p2',
        text: '[進度] other proj',
        author: { participantId: 'u2', name: 'Bob' },
      },
    ];
    assert.equal(filterMessages(items, { scope: 'mine', tag: '需確認', q: 'hello' }, 'p1', 'u1').length, 1);
    assert.equal(filterMessages(items, { scope: 'all', tag: '', q: '' }, 'p1', 'u1').length, 1);
  });

  it('resolves @mention targets excluding self', () => {
    const ppl = [
      { participantId: 'u1', name: 'Me' },
      { participantId: 'u2', name: 'Alice' },
    ];
    assert.deepEqual(resolveMentionTargets('@Me @Alice hi', ppl, 'u1'), ['u2']);
  });

  it('parses grantAsks lines and formats exact Chinese grant lines', () => {
    const sha = 'a'.repeat(40);
    const text = [
      '[需確認] 請協助授權：',
      `- 請同意 push：${sha}（平台版）`,
      `請同意部署：${sha}（平台版）`,
      `請同意正式庫遷移：${sha}`,
    ].join('\n');
    const gs = grantAsks(text);
    assert.equal(gs.length, 3);
    assert.equal(grantHead(gs[0]!), '同意 push：');
    assert.equal(grantLine(gs[0]!), `同意 push：${sha}（平台版）`);
    assert.equal(grantLine(gs[1]!), `同意部署：${sha}（平台版）`);
    assert.equal(grantLine(gs[2]!), `同意正式庫遷移：${sha}`);
    const label = grantLabelPair(gs);
    assert.ok(label.zh.includes('push＋部署 平台版'));
    assert.ok(label.zh.includes('正式庫遷移'));
    assert.ok(label.en.includes('push + deploy 平台版'));
    assert.ok(label.en.includes('production migration'));
  });
});

describe('aiParts', () => {
  it('分成結論和細節', () => {
    assert.deepEqual(aiParts('[完成] 做好了\n第二行\n第三行'), { head: '做好了\n第二行', rest: '第三行' });
    assert.deepEqual(aiParts('結論\n\n細節一\n細節二'), { head: '結論', rest: '細節一\n細節二' });
  });
});

describe('splitMentions', () => {
  it('區分 @名字、@名字·短代碼與內建 @所有人', () => {
    const ppl = [
      { name: 'claude-PO', shortCode: '398H' },
      { name: '小華', shortCode: 'AB12' },
    ];
    assert.deepEqual(splitMentions('請 @claude-PO 確認與 @小華·AB12 和 @所有人', ppl), [
      '請 ',
      { mention: '@claude-PO' },
      ' 確認與 ',
      { mention: '@小華·AB12' },
      ' 和 ',
      { mention: '@所有人' },
    ]);
    assert.deepEqual(splitMentions('不要誤切 @小華·XYZ9', ppl), ['不要誤切 @小華·XYZ9']);
  });
});

describe('rangeBounds', () => {
  it('計算 today／custom 整天與時分的 since／until（since 含、until 不含）', () => {
    const now = new Date(2026, 11, 7, 15, 30, 0, 0);
    assert.equal(rangeBounds({ time: '' }, now), null);
    assert.equal(rangeBounds({ time: 'today' }, now)?.since, new Date(2026, 11, 7, 0, 0, 0, 0).toISOString());

    const customDay = rangeBounds({ time: 'custom', dateFrom: '2026-12-06', dateTo: '2026-12-06' }, now);
    assert.equal(customDay?.since, new Date(2026, 11, 6, 0, 0, 0, 0).toISOString());
    assert.equal(customDay?.until, new Date(2026, 11, 7, 0, 0, 0, 0).toISOString());

    const customHm = rangeBounds(
      { time: 'custom', dateFrom: '2026-12-06T09:15', dateTo: '2026-12-06T17:30' },
      now,
    );
    assert.equal(customHm?.since, new Date(2026, 11, 6, 9, 15, 0, 0).toISOString());
    assert.equal(customHm?.until, new Date(2026, 11, 6, 17, 31, 0, 0).toISOString());

    assert.equal(rangeBounds({ time: 'custom', dateFrom: '2026-12-07', dateTo: '2026-12-06' }, now), null);
  });
});
