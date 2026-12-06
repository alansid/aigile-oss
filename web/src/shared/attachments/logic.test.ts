import assert from 'node:assert/strict';
import test from 'node:test';
import { fileProblem, MAX_SIZE, screenshotName, uniqueName } from './logic.ts';

test('不支援的格式、超過大小', () => {
  assert.equal(fileProblem('a.exe', 1), '不支援這種檔案，不會上傳');
  assert.equal(fileProblem('a.PNG', MAX_SIZE + 1), '超過 2 MB，不會上傳');
  assert.equal(fileProblem('a.png', MAX_SIZE), '');
});
test('同名加序號', () => {
  assert.equal(uniqueName(['a.png', 'a-2.png'], 'a.png'), 'a-3.png');
});
test('貼上的截圖用時間命名', () => {
  assert.equal(screenshotName('image/jpeg', new Date(2026, 0, 2, 3, 4, 5)), '截圖-20260102-030405.jpg');
});
