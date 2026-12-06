import test from 'node:test';
import assert from 'node:assert/strict';
import { credErrors, inviteLeft } from './logic.ts';

const errors = (username: string, password = 'password1', passwordAgain = password) =>
  credErrors({ username, password, passwordAgain }, '空白', '、');

test('帳號規則', () => {
  assert.equal(errors('').username, '請輸入帳號');
  assert.equal(errors('a b!').username, '只能用英文、數字和 . _ -，不能有：空白、!');
  assert.equal(errors('abc').username, '至少 4 個字');
  assert.equal(errors('Admin').username, '「admin」是保留帳號，換一個');
  assert.equal(errors('amy.w').username, '');
});

test('密碼規則', () => {
  assert.equal(errors('amyw', '123').password, '至少 8 碼（還差 5 碼）');
  assert.equal(errors('amyw', 'password1', 'password2').passwordAgain, '兩次輸入的密碼不一樣');
});

test('邀請剩多久', () => {
  assert.equal(inviteLeft(61_000), '1:01');
  assert.equal(inviteLeft(2 * 3_600_000), '2 小時 0 分');
  assert.equal(inviteLeft(3 * 24 * 3_600_000), '3 天 0 小時');
});
