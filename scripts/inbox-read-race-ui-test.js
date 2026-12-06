import assert from 'node:assert/strict';
import { findBrowser, startKit, until } from './browser-kit.js';

if (!findBrowser()) { console.log('inbox-read-race-ui-test：略過（找不到瀏覽器）'); process.exit(0); }
const kit = await startKit('inbox-read-race', { env:{ LIVE:'0' } });
try {
  const boss = (await kit.call(null, '/api/join', 'POST', {name:'收件人'})).body;
  const project = '預設專案';
  await kit.call(boss.token, '/api/projects/' + encodeURIComponent(project) + '/dm', 'PUT', {on:true});
  async function agent(name) {
    const result = await kit.call(boss.token, '/api/my-ais', 'POST', {name, projects:[project], roleKey:'PG', role:'PG',
      duties:'測試', style:'測試', autonomy:'測試', mustConfirm:'測試', handoff:'測試'});
    assert.equal(result.status, 201); return result.body.participantId;
  }
  const one = await agent('觀察甲'), two = await agent('觀察乙');
  const post = async (id, text) => assert.equal((await kit.call(kit.aiToken(id), '/api/dm', 'POST', {text, requestId:text})).status, 201);
  const pending = async () => (await kit.call(boss.token, '/api/notifications?status=pending')).body.items.filter(x => x.dm);
  const {js, login} = await kit.browser(1280, 900);
  const query = s => 'document.querySelector(' + JSON.stringify(s) + ')';
  const wait = (expr,label) => until(() => js(expr), 15000, label);
  const row = id => '.dm-note:has([data-dm-open="' + id + '"])';
  async function click(s) {
    await wait('!!' + query(s), s);
    await js(query(s) + '.click(); true');
  }
  await post(one,'甲的第一封'); await post(two,'乙的第一封');
  await login(boss.token,'/p/main/inbox');
  await wait('!!' + query(row(one)) + ' && !!' + query(row(two)), '兩列未讀');
  await js(`(() => {
    const original = window.fetch.bind(window);
    window.fetch = async (url, init) => {
      const path = new URL(url,location.origin).pathname;
      if (path === '/api/notifications/ack' && window.failNextAck) {
        window.failNextAck = false;
        return new Response(JSON.stringify({error:{code:'TEST_OFFLINE',message:'連線中斷'}}),{status:503});
      }
      const response = await original(url,init);
      if (path === '/api/notifications' && window.holdNextList) {
        window.holdNextList = false;
        await new Promise(resolve => { window.releaseNotes = resolve; });
      }
      return response;
    };
    return true;
  })()`);
  async function hold() {
    await js('window.releaseNotes=null;window.holdNextList=true;true');
    await click('[data-nav=inbox]');
    await wait('typeof window.releaseNotes === "function"', '保留收件清單的舊回應');
  }
  async function release() {
    await js('window.releaseNotes(); new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  }
  await hold(); await click(row(one) + ' [data-dm-read]');
  await until(async () => (await pending()).every(x => x.sender.participantId !== one), 10000, '後端已標讀');
  await release();
  assert.equal(await js('!!' + query(row(one))), false);
  assert.equal(await js('!!' + query(row(two))), true);
  await js('window.failNextAck=true;true');
  await click(row(two) + ' [data-dm-read]');
  await wait('!!' + query(row(two)), '網路錯誤後恢復未讀');
  assert.equal((await pending()).length,1);
  await post(one,'甲的新信');
  await hold();
  assert.equal(await js('!!' + query(row(one))),false);
  await click('[data-dm-toggle]:not([hidden])');
  await click('#dm-panel [data-dm-open="' + one + '"]');
  await wait(query('#dm-panel') + '?.textContent.includes("甲的新信")', '新信直接從私訊面板讀取');
  await until(async () => (await pending()).every(x => x.sender.participantId !== one),10000,'未顯示的通知已讀');
  await release();
  assert.equal(await js('!!' + query(row(one))), false);
  assert.equal(await js('!!' + query(row(two))), true);
  await click('#dm-panel [data-dm-close]');
  await post(one,'甲的下一封'); await click('[data-nav=inbox]');
  await wait('!!' + query(row(one)), '新通知仍顯示');
  await hold(); await click(row(two) + ' [data-dm-read]'); await click(row(one) + ' [data-dm-read]');
  await until(async () => !(await pending()).length, 10000, '連續讀取兩列');
  await release(); assert.equal(await js('document.querySelectorAll(".dm-note").length'),0);
  console.log('inbox-read-race-ui-test：已讀失敗、連續操作、新通知與先讀未顯示的對話均通過');
} finally { await kit.stop(); }
