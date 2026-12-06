import assert from 'node:assert/strict';
import test from 'node:test';
import { askShown, securityText } from './inbox-logic.ts';

test('預覽收合壓成一行，拿掉流程固定尾句', () => {
  assert.equal(askShown('甲\n乙：打開這張卡，在流程那一步勾。', false), '甲 乙。');
  assert.equal(askShown('甲\n乙', true), '甲\n乙');
});

test('安全通知依種類分句', () => {
  const [text, hint] = securityText(
    { id: '1', kind: 'password_login', detail: 'x · Chrome', createdAt: '' },
    '1/1',
    s => s,
  );
  assert.equal(text, '有新裝置用你的帳號密碼登入：Chrome · 1/1。');
  assert.match(hint, /我的裝置/);
});
