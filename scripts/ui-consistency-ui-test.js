// 整站統一——頁首主要按鈕、留言框、成員篩選、空狀態、人的紀錄、每頁只留一個主要按鈕
import './test-home.mjs';
import assert from 'node:assert/strict';
import { startKit, until, findBrowser } from './browser-kit.js';
if (!findBrowser()) { console.log('ui-consistency-ui-test：找不到瀏覽器，略過'); process.exit(0); }
const kit = await startKit('ui-consistency');
try {
  const { call, sql, BASE } = kit;
  const ok = async (t, r, m, b) => { const x = await call(t, r, m, b); assert.ok(x.status < 300, r + ' ' + JSON.stringify(x.body)); return x.body; };
  const o = await ok(null, '/api/join', 'POST', { name: '王小明', role: 'PO' }), me = o.participant.participantId;
  const h = await ok(null, '/api/join', 'POST', { name: '李小華', role: 'PM' });
  await ok(o.token, `/api/participants/${h.participant.participantId}/projects`, 'PUT', { projects: ['預設專案'] });
  const ai = await ok(o.token, '/api/my-ais', 'POST', { projects: ['預設專案'], roleKey: 'PG', role: '程式開發', name: '小程', duties: 't', style: 't', autonomy: 't', mustConfirm: 't', handoff: 't' });
  await ok(o.token, '/api/cards', 'POST', { project: '預設專案', title: '會議紀錄整理', type: '人類紀錄', requestId: 'c1' });
  await ok(o.token, '/api/cards', 'POST', { project: '預設專案', title: '退款流程', requestId: 'c2' });
  sql('UPDATE cards SET status = ?, owner_id = ? WHERE title = ?', '待確認', me, '退款流程');
  await ok(await kit.aiToken(ai.participantId), '/api/messages', 'POST', { project: '預設專案', text: ['[需確認] 小明，要不要先上？', '', '選項：', 'A. 先上', 'B. 下週'].join(String.fromCharCode(10)), recipientIds: [me], replyFrom: [me], requestId: 'm1' });
  const dec = await ok(await kit.aiToken(ai.participantId), '/api/cards', 'POST', { requestId: 'd1', project: '預設專案', type: '決策', title: '先做哪個', question: '先做哪個？', recommendation: '先上線', options: ['先上線', '再等一週', '不做'], impact: 'x', afterNext: 'x', deciderId: me });
  const { js, login, cdp } = await kit.browser(1280, 900);
  const go = async (url, wait) => { await cdp('Page.navigate', { url: BASE + url }); await until(() => js(wait), 15000, url); };
  await login(o.token, '/');

  // 12 訊息輸入框：附件、@ 在左，送出在最右；按 @ 開名單
  await go('/p/main/messages', "!!document.querySelector('#at-btn')?.offsetWidth");
  const x = await js("['#attach','#at-btn','#tag-btn','#send'].map(s => Math.round(document.querySelector(s).getBoundingClientRect().left)).join()");
  const xs = x.split(',').map(Number);
  assert.ok(xs.every((v, i) => !i || v > xs[i - 1]), '附件、@、類型、送出由左到右：' + x);
  await js("document.querySelector('#at-btn').click(); true");
  await until(() => js("document.querySelector('#mention-list').hidden === false"), 5000, '按 @ 開名單');
  assert.equal(await js("document.querySelector('#input').value"), '@');
  await js("(() => { const t = document.querySelector('#input'); t.value = '請看'; t.setSelectionRange(2, 2); document.querySelector('#at-btn').click(); return true; })()");
  assert.equal(await js("document.querySelector('#input').value"), '請看 @', '前面有字會補空白');
  await js("(() => { const t = document.querySelector('#input'); t.value = ''; t.dispatchEvent(new Event('input', { bubbles: true })); return true; })()");

  // 19、21 看板：專案首頁、人的紀錄、範本名稱沒有 emoji
  await go('/p/main/work', "!!document.querySelector('#page-work [data-card]')");
  assert.equal(await js("document.querySelector('[data-nav=\"overview\"]').textContent.trim().startsWith('專案首頁')"), true);
  await js("document.querySelector('#card-new').click(); true");
  await until(() => js("!!document.querySelector('[data-nc-tpl=\"\"]')"), 8000, '新增卡片');
  await until(() => js("document.querySelectorAll('[data-nc-tpl]').length > 1"), 8000, '範本');
  const tpl = await js("[...document.querySelectorAll('[data-nc-tpl]')].map(b => b.textContent.trim()).join()");
  assert.ok(!/\p{Extended_Pictographic}/u.test(tpl), '範本名稱沒有 emoji：' + tpl);
  const types = await js("[...document.querySelectorAll('[data-nt]')].filter(b => b.tagName === 'BUTTON').map(b => b.dataset.nt + '=' + b.textContent.trim()).join()");
  assert.match(types, /人類紀錄=人的紀錄/, '標籤是人的紀錄、資料值不變：' + types);

  // 9 要你處理：每列都是次要按鈕，藍底只有整批那顆（決策卡的建議選項另算）
  await go('/p/main/inbox', "!!document.querySelector('[data-ver-ok]')");
  assert.equal(await js("document.querySelector('[data-ver-ok]').classList.contains('primary')"), false);
  assert.equal(await js("document.querySelectorAll('#page-work .btn.primary:not([data-q-send]):not(.rec)').length"), 1);

  // 12 決定框：畫面順序＝Tab 順序，次要在左、主要在最右
  await until(() => js("!!document.querySelector('[data-q-send]')"), 8000, '決定框');
  const order = await js("[...document.querySelector('[data-q-send]').parentElement.querySelectorAll('button')].map(b => b.matches('[data-q-send]') ? 'send' : 'hold').join()");
  assert.equal(order, 'hold,send');
  assert.equal(await js("getComputedStyle(document.querySelector('[data-q-send]')).order"), '0', '不靠樣式排順序');

  // 12 決策卡：選項照卡上順序，建議的不換位置只加標示；先放著、只留言、不同意、要求補充排在選項前面
  await until(() => js(`!!document.querySelector('[data-inl-root="c:${dec.cardId}"] .inl-opts')`), 8000, '決策卡選項');
  const decBtns = JSON.parse(await js(`JSON.stringify([...document.querySelectorAll('[data-inl-root="c:${dec.cardId}"] .inl-actions button')].map(b => ({ a: b.dataset.inlAct, r: b.dataset.result || '', rec: !!b.querySelector('.rec-tag'), top: Math.round(b.getBoundingClientRect().top) })))`));
  assert.deepEqual(decBtns.map(b => b.r || b.a), ['defer', 'opinion', '不同意', '要求補充', '先上線', '再等一週', '不做']);
  assert.deepEqual(decBtns.filter(b => b.rec).map(b => b.r), ['先上線'], '只有建議的有標示');
  assert.equal(new Set(decBtns.slice(4).map(b => b.top)).size, 1, '選項自成一列');
  assert.ok(decBtns[4].top > decBtns[0].top, '選項在動作下面一列');

  // 20 沒有人卡住：一句話，不放按鈕
  for (const u of ['overview', 'team']) {
    await go('/p/main/' + u, "!!document.querySelector('.empty-box')");
    assert.equal(await js("document.querySelector('.empty-box').textContent.trim()"), '最近 7 天沒有人卡住。', u);
  }

  // 20 文件空狀態：一句話＋一個按鈕
  await go('/p/main/files', "!!document.querySelector('#files-pane')");
  await until(() => js("document.querySelectorAll('#files-pane .empty-box [data-doc-act=\"upload\"]').length === 1"), 8000, '文件空狀態有上傳按鈕');

  // 18 管理員成員頁：類型用下拉，跟角色同一種控制
  await go('/admin', "[...document.querySelectorAll('nav button, aside button, nav a, aside a')].some(x => x.textContent.includes('成員'))");
  await js("[...document.querySelectorAll('nav button, aside button, nav a, aside a')].find(x => x.textContent.includes('成員')).click(); true");
  await until(() => js("!!document.querySelector('[data-fb-kind]')"), 8000, '成員頁');
  assert.equal(await js("document.querySelector('[data-fb-kind]').tagName"), 'SELECT');
  assert.equal(await js("document.querySelectorAll('.fb-kind').length + document.querySelectorAll('.pm-note').length"), 0, '沒有藍底選項、沒有整段圖例');
  const pick = v => js(`(() => { const s = document.querySelector('[data-fb-kind]'); s.value = '${v}'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  const names = () => js("document.querySelector('.pm-table').innerText");
  await pick('ai');
  await until(async () => !(await names()).includes('李小華'), 5000, '只看 AI');
  assert.match(await names(), /小程/);
  await pick('human');
  await until(async () => (await names()).includes('李小華'), 5000, '只看人');
  assert.ok(!(await names()).includes('小程'));
  await pick('');
  console.log('ui-consistency-ui-test：全部通過');
} finally { await kit.stop(); }
