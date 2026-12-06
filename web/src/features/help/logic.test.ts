import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { filterReleases, parseHelpChapter, parseHelpTextTokens, releaseTitle } from './logic.ts';

describe('help & releases logic', () => {
  it('parses valid chapter numbers', () => {
    assert.equal(parseHelpChapter('1'), 1);
    assert.equal(parseHelpChapter('7'), 7);
    assert.equal(parseHelpChapter('0'), 0);
    assert.equal(parseHelpChapter('abc'), 0);
  });

  it('selects localized release title when commit has no sha', () => {
    assert.equal(releaseTitle({ title: '中文標題 · English title' }, false), '中文標題');
    assert.equal(releaseTitle({ title: '中文標題 · English title' }, true), 'English title');
    assert.equal(releaseTitle({ sha: 'abc1234', title: 'fix: bug · details' }, true), 'fix: bug · details');
  });

  it('filters releases by version, card, or commit text', () => {
    const items = [
      {
        version: '1.2.0',
        at: '2026-01-01',
        cards: ['PLAT-10'],
        fixes: [],
        causes: [],
        commits: [{ sha: 'deadbeef', title: 'add login' }],
      },
      {
        version: '1.1.0',
        at: '2025-12-01',
        cards: ['PLAT-5'],
        fixes: [],
        causes: [],
        commits: [{ sha: 'cafe1234', title: 'init' }],
      },
    ];
    assert.equal(filterReleases(items, 'v1.2', false).length, 1);
    assert.equal(filterReleases(items, 'plat-5', false).length, 1);
    assert.equal(filterReleases(items, 'deadb', false).length, 1);
  });

  it('tokenizes bold and desktop/mobile help markers', () => {
    const tokens = parseHelpTextTokens('Click **here** on {桌機|手機} now');
    assert.equal(tokens.length, 5);
    assert.equal(tokens[1]?.bold, true);
    assert.equal(tokens[1]?.text, 'here');
    assert.equal(tokens[3]?.desk, '桌機');
    assert.equal(tokens[3]?.mob, '手機');
  });
});
