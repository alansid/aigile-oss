// 概觀的數字由伺服器算，不受看板載入上限影響
// 1. 未結案超過 200 張時，完成、新建、每天幾張、最近完成仍然對（已封存的算在完成那天）
// 2. 待驗收／決定＝看板「待確認」欄；已完成還沒驗收另外寫；只算這個專案；時區照瀏覽器的每天 0 點
// 3. 參數錯、別人的專案擋下；畫面顯示伺服器的數字
// 用法：node scripts/card-stats-test.js
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { findBrowser, startKit, until } from './browser-kit.js';

process.env.AIGILE_TEST_PROJECTS = '1';
const kit = await startKit('card-stats');
try {
  const me = (await kit.call(null, '/api/join', 'POST', { name: '概觀測試', role: 'PO' })).body, id = me.participant.participantId;
  const items = (await kit.call(me.token, '/api/projects')).body.items, pj = items[0].id, other = items.find(p => p.id !== pj).id;
  const day = n => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - n); return d; };
  const days = Array.from({ length: 7 }, (_, i) => day(6 - i));
  const iso = (n, h) => new Date(day(n).getTime() + h * 3600_000).toISOString();
  let no = 1000;
  const put = (project, title, status, { created, done = null, verified = null, updated = done || created }) => {
    no += 1;
    kit.sql('INSERT INTO cards (uid, title, status, created_by, project, proj_no, created_at, updated_at, done_by, done_at, verified_by, verified_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      'u' + no, title, status, id, project, no, created, updated, done && id, done, verified && id, verified);
  };
  for (let i = 0; i < 230; i++) put(pj, '未結案 ' + i, '進行中', { created: iso(20, 1), updated: iso(0, 0) }); // 未結案就超過看板 200 張
  for (let i = 0; i < 4; i++) put(pj, '前天完成 ' + i, '已完成', { created: iso(10, 1), done: iso(2, 3 + i) });
  put(pj, '三天前完成、已封存', '已封存', { created: iso(30, 1), done: iso(3, 23.5), verified: iso(3, 23.6), updated: iso(0, 0) });
  put(pj, '剛過 0 點完成', '已完成', { created: iso(5, 1), done: iso(3, 0), verified: iso(3, 1) });
  put(pj, '八天前完成', '已完成', { created: iso(9, 1), done: iso(8, 1), updated: iso(8, 1) });
  put(pj, '等人決定', '待確認', { created: iso(1, 1) });
  put(pj, '卡住的', '受阻', { created: iso(12, 1) });
  put(other, '別的專案完成', '已完成', { created: iso(1, 1), done: iso(1, 2) });
  put(other, '別的專案卡住', '受阻', { created: iso(1, 1) });

  const url = (project, list) => `/api/projects/${encodeURIComponent(project)}/card-stats?days=${encodeURIComponent(list.map(d => (d.toISOString ? d.toISOString() : d)).join(','))}`;
  const r = await kit.call(me.token, url(pj, days));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const s = r.body;
  assert.equal(s.done, 6, '最近 7 天完成（含已封存、不含八天前、不含別的專案）');
  assert.deepEqual(s.perDay, [0, 0, 0, 2, 4, 0, 0], '每天幾張照那天 0 點切');
  assert.equal(s.created, 2, '新建：等人決定、剛過 0 點完成');
  assert.equal(s.waiting, 1, '待驗收／決定＝待確認欄');
  assert.deepEqual([s.unverified.count, s.unverified.oldest], [5, iso(8, 1)], '已完成還沒驗收另外算');
  assert.deepEqual(s.review, { count: 6, unverified: { count: 5, oldest: iso(8, 1) } }, '等確認＝待確認＋做完還沒驗收');
  assert.deepEqual([s.stuck.count, s.stuck.items[0].title], [1, '卡住的']);
  assert.deepEqual(s.recentDone.map(c => c.title), ['前天完成 3', '前天完成 2', '前天完成 1', '前天完成 0', '三天前完成、已封存'], '最近完成沒被截掉');
  assert.equal(s.recentDone[0].done.by.name, '概觀測試');
  const shifted = days.map(d => new Date(d.getTime() + 3600_000)); // 時區差 1 小時：剛過 0 點完成的算前一天
  assert.equal((await kit.call(me.token, url(pj, shifted))).body.perDay[2], 1);
  assert.equal((await kit.call(me.token, url(pj, ['x']))).status, 400);
  assert.equal((await kit.call(me.token, url(pj, [days[1], days[0]]))).status, 400, '要由舊到新');
  assert.equal((await kit.call(me.token, url(pj, [day(40)]))).status, 400, '最多 32 天');
  const guest = (await kit.call(null, '/api/join', 'POST', { name: '別的專案的人', role: 'UX' })).body;
  assert.equal((await kit.call(me.token, '/api/participants/' + guest.participant.participantId + '/projects', 'PUT', { projects: [other] })).status, 200);
  assert.equal((await kit.call(guest.token, url(pj, days))).status, 403, '別的專案看不到');

  if (!findBrowser()) console.log('card-stats-test：API 通過，沒有瀏覽器略過畫面');
  else {
    const ui = await kit.browser(1280, 800);
    await ui.login(me.token, '/p/' + encodeURIComponent(pj) + '/overview');
    await until(() => ui.js("document.querySelectorAll('.overview-stats strong').length === 4"), 15000, '概觀');
    assert.deepEqual(await ui.js("[...document.querySelectorAll('.overview-stats strong')].map(x => Number(x.textContent))"), [2, 6, 6, 1]);
    const text = await ui.js("document.querySelector('.overview-stats').textContent");
    assert.match(text, /等確認/);
    assert.match(text, /其中 5 張做完還沒驗收/);
    assert.deepEqual(await ui.js("[...document.querySelectorAll('.overview-chart b')].map(x => Number(x.textContent))"), [0, 0, 0, 2, 4, 0, 0]);
    assert.match(await ui.js("document.querySelector('#page-work').textContent"), /三天前完成、已封存/);
    if (process.env.AIGILE_SCREENSHOTS) { fs.mkdirSync(process.env.AIGILE_SCREENSHOTS, { recursive: true }); const p = await ui.cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(process.env.AIGILE_SCREENSHOTS, '-概觀-1280.png'), Buffer.from(p.result.data, 'base64')); }
    // 看板各欄張數、清單檢視的張數也是真正的張數（載進來只有 200 張）
    await ui.js("localStorage.setItem('aigile-work-view', 'B'); true");
    await ui.login(me.token, '/p/' + encodeURIComponent(pj) + '/work');
    await until(() => ui.js("!!document.querySelector('[data-view]')"), 15000, '看板頁');
    await ui.js("document.querySelector('[data-view=B]')?.click(); true");
    await until(() => ui.js("!!document.querySelector('.bcol[data-col=\"進行中\"] .wcount')"), 15000, '看板');
    const col = st => ui.js(`Number(document.querySelector('.bcol[data-col="${st}"] .wcount')?.textContent)`);
    assert.deepEqual([await col('進行中'), await col('待確認'), await col('受阻'), await col('已完成')], [230, 6, 1, 1], '各欄是真正的張數（等確認含做完沒驗收的五張）');
    await ui.js("document.querySelector('[data-view]:not([data-view=B])').click(); true");
    await until(() => ui.js("!!document.querySelector('[data-filter=\"已完成\"] span')"), 15000, '清單');
    assert.equal(await ui.js("Number(document.querySelector('.wchips [data-filter=\"已完成\"] span').textContent)"), 1, '清單的已完成');
    assert.equal(await ui.js("Number(document.querySelector('.wchips [data-filter=open] span').textContent)"), 237, '未完成＝前四欄');
    assert.deepEqual(await ui.js("['blocked', 'done'].map(c => Number(document.querySelector('.wpanel.' + c + ' .wcount').textContent))"), [1, 1], '卡住、最近完成兩格');
    // 沒載進來的卡被別人改完成：同步後張數跟著變
    const before = await ui.js("Number(document.querySelector('.wchips [data-filter=open] span').textContent)");
    const hid = (await kit.call(me.token, '/api/cards?q=' + encodeURIComponent('未結案 0'))).body.items.find(c => c.title === '未結案 0');
    assert.equal((await kit.call(me.token, '/api/cards/' + hid.cardId, 'PATCH', { version: hid.version, status: '已完成' })).status, 200);
    await until(() => ui.js(`Number(document.querySelector('.wchips [data-filter=open] span')?.textContent) === ${before - 1}`), 60000, '同步後張數');
    assert.equal(await ui.js("Number(document.querySelector('.wchips [data-filter=\"已完成\"] span').textContent)"), 2);
    await ui.login(me.token, '/p/' + encodeURIComponent(pj) + '/overview');
    await until(() => ui.js("!!document.querySelector('[data-project-card]')"), 15000, '回概觀');
    await ui.js("document.querySelector('[data-project-card]').click(); true");
    await until(() => ui.js("/未結案 0|前天完成 3/.test(document.querySelector('#card-drawer')?.textContent || '')"), 15000, '看板沒載到的卡也點得開');
  }
  console.log('card-stats-test：全部通過');
} finally { await kit.stop(); }
