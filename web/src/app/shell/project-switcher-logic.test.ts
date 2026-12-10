import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matches, moveActive, placeUnderCard, splitMatch } from './project-switcher-logic.ts';

const card = { top: 60, right: 228, bottom: 116, width: 216 };
const button = { top: 70, right: 219, bottom: 106, width: 36 };

test('opens under the card with the same width', () => {
  assert.deepEqual(placeUnderCard(card, button, false), {
    side: 'bottom',
    align: 'end',
    sideOffset: 14,
    alignOffset: -9,
    width: 216,
  });
});
test('opens to the right at 240 when the sidebar is collapsed', () => {
  assert.deepEqual(placeUnderCard(card, button, true), {
    side: 'right',
    align: 'start',
    sideOffset: 15,
    alignOffset: -10,
    width: 240,
  });
});
test('matches names without regard to case and splits out the match', () => {
  assert.equal(matches('Test Platform', ' plat '), true);
  assert.equal(matches('測試平台', '行銷'), false);
  assert.deepEqual(splitMatch('Test Platform', 'plat'), ['Test ', 'Plat', 'form']);
  assert.deepEqual(splitMatch('Trial', ''), ['Trial', '', '']);
});
test('moves through rows and wraps', () => {
  assert.equal(moveActive(-1, 1, 3), 0);
  assert.equal(moveActive(-1, -1, 3), 2);
  assert.equal(moveActive(2, 1, 3), 0);
  assert.equal(moveActive(0, 1, 0), -1);
});
