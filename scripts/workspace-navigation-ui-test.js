import assert from 'node:assert/strict';
import { findBrowser, startKit, until } from './browser-kit.js';

if (!findBrowser()) { console.log('workspace-navigation-ui-test：略過（找不到瀏覽器）'); process.exit(0); }
const kit = await startKit('workspace-navigation');
try {
  const join = async name => (await kit.call(null, '/api/join', 'POST', {name})).body;
  const owner = await kit.deviceJoin('工作區主管', 'nav-owner'), author = await join('內容作者');
  async function call(person, workspace, path, payload) {
    const res = await fetch(kit.BASE + path, {method:payload ? 'POST' : 'GET', headers:{
      Authorization:'Bearer ' + person.token, 'X-Aigile-Workspace':workspace, 'Content-Type':'application/json'
    }, body:payload ? JSON.stringify(payload) : undefined});
    assert.ok(res.ok, path + ' ' + res.status);
    return res.json();
  }
  const second = await call(owner, 'default', '/api/workspaces', {name:'第二測試區'});
  await call(owner, second.id, '/api/workspaces/' + second.id + '/members', {participantId:author.participant.participantId});
  async function seed(zone, name, slug) {
    const p = await call(owner, zone, '/api/projects', {name, slug, visibility:'open'});
    await call(author, zone, '/api/projects/' + encodeURIComponent(p.id) + '/join', {});
    const card = await call(owner, zone, '/api/cards', {project:p.id, title:name+'工作卡', requestId:'card-'+slug, ownerId:owner.participant.participantId, status:'進行中'});
    const m = await call(author, zone, '/api/messages', {project:p.id, text:'[需確認] '+name+'待決事項', requestId:'decision-'+slug,
      recipientIds:[owner.participant.participantId], replyFrom:[owner.participant.participantId]});
    return {zone, name, slug, project:p.id, card:card.cardId, message:m.messageId};
  }
  const a = await seed('default','主區專屬','first-nav'), b = await seed(second.id,'次區專屬','second-nav');
  const note = await call(author, a.zone, '/api/messages', {project:a.project,
    requestId:'unconfirmed-ack', text:'[通知] 尚未完成已讀', recipientIds:[owner.participant.participantId]});
  const notification = (await call(owner, a.zone, '/api/notifications')).items.find(n => n.messageId === note.messageId);
  const ack = '[data-note-ack="' + notification.notificationId + '"]';
  const {js, goto, login} = await kit.browser();
  const query = s => 'document.querySelector(' + JSON.stringify(s) + ')';
  const wait = (expr, label) => until(() => js(expr), 18000, label);
  async function click(s) {
    await wait(query(s) + ' && !' + query(s) + '.disabled', s);
    await js(query(s) + '.click();true');
  }
  async function verify(own, other) {
    await goto('/hub');
    await wait(query('#page-work') + '?.textContent.includes(' + JSON.stringify(own.name) + ')', '總覽含本區專案');
    assert.equal(await js(query('#page-work') + '.textContent.includes(' + JSON.stringify(other.name) + ')'), false);
    await goto('/p/' + own.slug + '/work');
    await wait('performance.getEntriesByName("aigile:shown").length && !!document.querySelector("#tb-page [data-view=B]")', '看板主畫面載入完成');
    await click('#tb-page [data-view=B]');
    try {
      await wait('!!' + query('.bcol [data-card="' + own.card + '"]'), '看板顯示本區卡片');
    } catch (err) {
      const board = await js('({text:document.querySelector("#page-work")?.innerText.slice(0,450), selected:document.querySelector("#tb-page [data-view=B]")?.ariaPressed, cards:[...document.querySelectorAll(".bcol [data-card]")].map(el=>el.dataset.card)})');
      throw new Error(own.slug + ' ' + JSON.stringify(board), {cause:err});
    }
    assert.equal(await js('!!' + query('.bcol [data-card="' + other.card + '"]')), false);
    await goto('/p/' + own.slug + '/messages');
    await wait('!!' + query('#msg-' + own.message), '訊息只在本區顯示');
    assert.equal(await js('!!' + query('#msg-' + other.message)), false);
    await goto('/p/' + own.slug + '/inbox');
    await wait(query('#page-work') + '?.textContent.includes(' + JSON.stringify(own.name+'待決事項') + ')', '本區待處理事項');
    assert.equal(await js(query('#page-work') + '.textContent.includes(' + JSON.stringify(other.name+'待決事項') + ')'), false);
  }
  async function switchTo(zone) {
    await click('[data-av=workspaces]'); await click('[data-switch-workspace="' + zone + '"]');
    await wait('(sessionStorage.getItem("aigile-workspace") || "default") === ' + JSON.stringify(zone) + ' && !document.querySelector("#app").hidden && !document.querySelector("[data-switch-workspace]")', '切換完成');
  }
  await login(owner.token);
  await verify(a,b);
  await js(`(() => {
    const original = window.fetch.bind(window);
    window.fetch = (url,init) => {
      if (new URL(url,location.origin).pathname === '/api/notifications/ack') {
        window.ackInFlight = true;
        return new Promise(() => {});
      }
      return original(url,init);
    };
    return true;
  })()`);
  await click(ack); await wait('window.ackInFlight === true', '主區已送出但尚未完成 ACK');
  await switchTo(b.zone); await verify(b,a);
  assert.equal(await js('!!' + query(ack)), false);
  await switchTo(a.zone); await verify(a,b);
  await wait('!!' + query(ack), '回主區後未完成的 ACK 仍可處理');
  await click(ack);
  await until(async () => !(await call(owner, a.zone, '/api/notifications?status=pending')).items.some(n=>n.notificationId===notification.notificationId),
    10000,'在正確工作區完成 ACK');
  console.log('workspace-navigation-ui-test：切往次區並返回後，專案、看板、訊息與待處理清單都在正確工作區');
} finally { await kit.stop(); }
