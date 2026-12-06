import assert from 'node:assert/strict';
import { findBrowser, startKit, until } from './browser-kit.js';

if (!findBrowser()) {
  console.log('message-recovery-ui-test：略過（找不到瀏覽器）');
  process.exit(0);
}
const kit = await startKit('message-recovery');
try {
  const password = 'message-fixture-password', username = 'message-owner';
  await kit.call(null, '/api/join', 'POST', { name: '群聊管理員', username, password, passwordAgain: password });
  const device = (await kit.call(null, '/api/auth/password', 'POST', { username, password })).body;
  const api = async (path, method = 'GET', body) => {
    const r = await kit.call(device.token, path, method, body);
    assert.ok(r.status < 300, method + ' ' + path + ' ' + r.status);
    return r.body;
  };
  const project = await api('/api/projects', 'POST', { name: '群聊驗收', slug: 'chat-check' });
  const posted = await api('/api/messages', 'POST', { requestId: 'one', project: project.id, text: '待復原的群聊內容' });
  const { js, goto, login } = await kit.browser();
  const query = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
  const wait = (expression, label, ms = 15000) => until(() => js(expression), ms, label);
  const click = async selector => {
    const el = query(selector);
    await wait(el + ' && !' + el + '.disabled', selector);
    await js(el + '.click(); true');
  };
  const row = '#msg-' + posted.messageId;
  async function toggle() {
    const permission = row + ' [data-message-permission]';
    await wait(query(permission) + ' || ' + query(row + ' [data-message-recovery]'), '訊息操作已載入');
    if (await js('!!' + query(permission))) await click(permission);
    await click(row + ' [data-message-recovery]');
  }
  await login(device.token, '/p/chat-check/messages');
  await wait(query(row) + '?.textContent.includes("待復原的群聊內容")', '訊息初始顯示');
  await toggle();
  await click('.confirm-root [data-close]');
  assert.equal((await api('/api/messages/' + posted.messageId)).text, '待復原的群聊內容');
  await toggle(); await click('.confirm-root [data-ok]');
  await wait(query(row) + '?.textContent.includes("這則訊息已刪除")', '刪除後顯示佔位文字');
  await toggle();
  await wait(query(row) + '?.textContent.includes("待復原的群聊內容")', '復原同一筆訊息');
  // 保持頁面開啟，從另一請求改變同一個 sequence，瀏覽器須自行同步。
  await api('/api/messages/' + posted.messageId, 'DELETE');
  await wait(query(row) + '?.textContent.includes("這則訊息已刪除")', '同步外部刪除', 90000);
  await api('/api/messages/' + posted.messageId + '/restore', 'POST');
  await wait(query(row) + '?.textContent.includes("待復原的群聊內容")', '同步外部復原', 90000);
  await goto('/p/chat-check/settings/basics');
  await click('[data-clear-project-chat]'); await click('.confirm-root [data-close]');
  assert.equal((await api('/api/messages/' + posted.messageId)).text, '待復原的群聊內容');
  await click('[data-clear-project-chat]');
  await wait('!!' + query('.confirm-root [data-expect]'), '輸入專案名稱');
  await js('const confirmName=document.querySelector(".confirm-root [data-expect]"); confirmName.value="群聊驗收"; confirmName.dispatchEvent(new Event("input")); true');
  await click('.confirm-root [data-ok]');
  await wait('!!' + query('#device-reauth'), '清空需要再驗證');
  await js('const f=document.querySelector("#device-reauth"); f.querySelector("[type=password]").value=' +
    JSON.stringify(password) + '; f.requestSubmit(); true');
  await until(async () => (await api('/api/messages/' + posted.messageId)).deletedAt, 15000, '群聊已清空');
  await click('[data-restore-cleared-chat]');
  await click('[data-restore-kind="1"]');
  await until(async () => (await api('/api/messages/' + posted.messageId)).text === '待復原的群聊內容', 15000, '清除批次復原');
  await click('#modal-root [data-close]');
  await goto('/p/chat-check/messages');
  await wait(query(row) + '?.textContent.includes("待復原的群聊內容")', '離開復原清單後返回對話');
  console.log('message-recovery-ui-test：刪除、同步、取消清空及批次還原通過');
} finally {
  await kit.stop();
}
