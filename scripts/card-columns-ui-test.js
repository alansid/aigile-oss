// 卡片標籤簡化：看板五欄、一張卡只有「卡號、標題、一行等誰」、小標籤只留「決策」、「受阻／阻塞」畫面一律叫「卡住」
// 只改畫面：狀態與類型的資料值、舊卡都不變；counts 多一個 byColumn，原本欄位不變
// 用法：node scripts/card-columns-ui-test.js（截圖：AIGILE_SHOTS=資料夾）
import './test-home.mjs';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { startKit, until, findBrowser, sleep } from './browser-kit.js';

if (!findBrowser()) { console.log('card-columns-ui-test：略過（找不到 Chrome／Edge）'); process.exit(0); }
const kit = await startKit('card-columns');
try {
  const { call, sql, BASE } = kit;
  const ok = async (t, r, m, b) => { const x = await call(t, r, m, b); assert.ok(x.status < 300, r + ' ' + JSON.stringify(x.body)); return x.body; };
  const o = await ok(null, '/api/join', 'POST', { name: '王小明', role: 'PO' }), me = o.participant.participantId;
  const h = await ok(null, '/api/join', 'POST', { name: '李小華', role: 'PM' }), hid = h.participant.participantId;
  await ok(o.token, `/api/participants/${hid}/projects`, 'PUT', { projects: ['預設專案'] });
  const ai = await ok(o.token, '/api/my-ais', 'POST', { projects: ['預設專案'], roleKey: 'PG', role: '程式開發', name: '小程', duties: 't', style: 't', autonomy: 't', mustConfirm: 't', handoff: 't' }), aid = ai.participantId;
  let n = 0;
  const ids = {};
  const card = async (title, set = {}, body = {}) => {
    const r = await ok(o.token, '/api/cards', 'POST', { project: '預設專案', title, requestId: 'cc-' + (++n), ...body });
    for (const [k, v] of Object.entries({ owner_id: aid, ...set })) sql(`UPDATE cards SET ${k} = ? WHERE title = ?`, v, title);
    return (ids[title] = r.cardId);
  };
  const at = new Date().toISOString(), done = { status: '已完成', done_by: aid, done_at: at };
  await card('待整理的', { status: '待整理' });
  await card('沒人接', { status: '待處理', owner_id: null });
  await card('等我回', { status: '進行中', wait_for_id: me });
  await card('等前置', { status: '進行中' });
  await card('阻塞型進行中', { status: '進行中', blocker: '舊的原因' }, { type: '阻塞' });
  await card('金流帳號', { status: '受阻', blocker: '等廠商給帳號' }, { type: '阻塞' });
  await card('退款流程', { status: '待確認', wait_for_id: me });
  await card('會員說明', { status: '待確認', wait_for_id: hid });
  await card('先做哪種', { status: '待確認', wait_for_id: me }, { type: '決策', question: '先做哪種？', options: ['刷卡', '轉帳'], deciderId: me });
  await card('做完沒驗', done);
  await card('決定過的', { ...done, done_by: me, decision_result: '刷卡', wait_for_id: null }, { type: '決策', question: '選？', options: ['刷卡'], deciderId: me });
  await card('驗收過', { ...done, verified_by: me, verified_at: at });
  await card('會議紀錄', { status: '進行中', owner_id: null }, { type: '人類紀錄' });
  await ok(o.token, `/api/cards/${ids['等前置']}/links`, 'POST', { kind: 'blockedBy', cardId: ids['待整理的'] });

  // 伺服器：多一個 byColumn，原本的欄位照舊
  const c1 = (await ok(o.token, '/api/cards?limit=1&counts=1')).counts;
  assert.deepEqual(c1.byColumn['預設專案'], { 待處理: 2, 進行中: 3, 受阻: 1, 待確認: 4, 已完成: 2 });
  assert.deepEqual(c1.byStatus['預設專案'], { 待整理: 1, 待處理: 1, 進行中: 4, 受阻: 1, 待確認: 3, 已完成: 3 }, '原本的狀態張數不變（含紀錄卡）');
  assert.deepEqual(Object.keys(c1).sort(), ['archived', 'boardLimit', 'byColumn', 'byStatus', 'open', 'openByProject']);
  assert.equal(c1.openByProject['預設專案'], 10);

  const { js, login, cdp } = await kit.browser(1280, 900);
  const shot = async name => { const d = process.env.AIGILE_SHOTS; if (!d) return; fs.mkdirSync(d, { recursive: true }); await sleep(600); fs.writeFileSync(path.join(d, name + '.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); };
  const J = async code => JSON.parse(await js(`JSON.stringify(${code})`));
  const view = async v => { await js(`document.querySelector('[data-view="${v}"]').click(); true`); };
  await login(o.token, '/p/main/work');
  await until(() => js("!!document.querySelector('[data-view=\"B\"]')"), 15000, '工作頁');
  await view('B');
  await until(() => js("document.querySelectorAll('.bcol').length === 5"), 8000, '五欄');

  // 1 五欄與每欄的卡
  assert.deepEqual(await J("[...document.querySelectorAll('.bcol')].map(c => c.querySelector('.bcol-head b').textContent + ' ' + c.querySelector('.wcount').textContent)"),
    ['待處理 2', '進行中 3', '卡住 1', '等確認 4', '已完成 2']);
  const inCol = st => J(`[...document.querySelectorAll('.bcol[data-col="${st}"] [data-card]')].map(c => c.dataset.card).sort()`);
  const want = (...t) => t.map(x => ids[x]).sort();
  assert.deepEqual(await inCol('待處理'), want('待整理的', '沒人接'), '待整理併進待處理');
  assert.deepEqual(await inCol('待確認'), want('退款流程', '會員說明', '先做哪種', '做完沒驗'), '做完沒驗在等確認');
  assert.deepEqual(await inCol('已完成'), want('決定過的', '驗收過'), '已完成只放驗收過的、決定過的');
  assert.equal(await js(`!!document.querySelector('.board [data-card="${ids['會議紀錄']}"]')`), false, '紀錄卡不在看板');

  // 2 卡片：卡號、標題、一行等誰；小標籤只有決策
  const tile = t => J(`(() => { const e = document.querySelector('.ctile[data-card="${ids[t]}"]'), w = e.querySelector('.cwho'); return { kids: [...e.children].map(x => x.className || x.tagName), who: w.textContent.replace(w.querySelector('.avatar')?.textContent || '', '').trim(), cls: [...w.classList].filter(c => c === 'me' || c === 'bad').join(' '), tags: [...e.querySelectorAll('.ctype, .pill-tag, .cmark')].map(x => x.textContent), btn: e.querySelectorAll('button').length }; })()`);
  for (const [t, who, cls] of [['待整理的', '小程', ''], ['沒人接', '還沒有人接', ''], ['等我回', '等你回覆', 'me'], ['等前置', `等 ${ids['待整理的']} 做完`, ''], ['阻塞型進行中', '小程', ''],
    ['金流帳號', '卡住：等廠商給帳號', 'bad'], ['退款流程', '等你驗收', 'me'], ['會員說明', '等 李小華 驗收', ''], ['先做哪種', '等你決定', 'me'], ['做完沒驗', '等人驗收', '']]) {
    const x = await tile(t);
    const v = t === '做完沒驗'; // PLAT-586：等確認欄能驗的卡多一段「勾選＋驗收通過」
    assert.deepEqual([x.who, x.cls, x.btn], [who, cls, v ? 1 : 0], t);
    assert.deepEqual(x.kids, ['ctile-top', 'ctile-title', x.kids[2], ...(v ? ['ctile-verify'] : [])], t + (v ? '：三段＋驗收' : '：只有三段'));
    assert.deepEqual(x.tags, t === '先做哪種' ? ['決策'] : [], t + ' 小標籤');
  }
  const colors = await J("['.cwho.me', '.cwho.bad'].map(s => getComputedStyle(document.querySelector(s)).color)");
  assert.deepEqual(colors, ['rgb(29, 78, 216)', 'rgb(153, 27, 27)'], '輪到你藍字、卡住紅字：' + colors);
  await shot('01-看板-1280');

  // 5 拖曳：資料值照舊
  const drop = (t, col) => js(`(() => { const dt = new DataTransfer(); dt.setData('text/plain', '${ids[t]}'); document.querySelector('.bcol[data-col="${col}"]').dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: dt })); return true; })()`);
  const get = async t => ok(o.token, '/api/cards/' + ids[t]);
  await drop('待整理的', '待處理'); await sleep(500);
  assert.equal((await get('待整理的')).status, '待整理', '同一欄放下不改資料');
  await drop('沒人接', '待確認');
  await until(async () => (await get('沒人接')).status === '待確認', 5000, '拖到等確認＝待確認');
  await drop('做完沒驗', '已完成');
  await until(async () => !!(await get('做完沒驗')).verified, 5000, '拖到已完成＝驗收通過');

  // 4 工作總覽：狀態列、紀錄分頁、請 AI 整理
  await view('A');
  await until(() => js("!!document.querySelector('.wchips')"), 5000, '工作總覽');
  assert.deepEqual(await J("[...document.querySelectorAll('.wchips button')].map(b => b.firstChild.textContent.trim())"), ['未完成', '待處理', '進行中', '卡住', '等確認', '已完成（7 天）', '已封存', '紀錄']);
  assert.equal(await js("!!document.querySelector('[data-ask-ai]')"), false);
  await js("document.querySelector('[data-filter=\"人類紀錄\"]').click(); true");
  await until(() => js(`!!document.querySelector('.crows [data-card="${ids['會議紀錄']}"]')`), 5000, '紀錄分頁');
  assert.equal(await js("document.querySelectorAll('.crows [data-card]').length"), 1, '只有紀錄卡');
  assert.equal(await js("document.querySelector('[data-ask-ai]').textContent"), '請 AI 整理這 1 張');
  await js("document.querySelector('.wchips').scrollIntoView({ block: 'start' }); true");
  await shot('02-紀錄分頁-1280');
  await js("document.querySelector('[data-filter=\"open\"]').click(); true");
  await until(() => js("document.querySelectorAll('.crows [data-card]').length > 5"), 5000, '未完成');
  assert.equal(await js(`!!document.querySelector('.crows [data-card="${ids['會議紀錄']}"]')`), false);
  await js("document.querySelector('.wchips').scrollIntoView({ block: 'start' }); true");
  await shot('03-工作總覽-1280');

  // 3 用詞：新增卡片不能選阻塞、畫面不出現受阻／阻塞／待整理
  await js("document.querySelector('#card-new').click(); true");
  await until(() => js("document.querySelectorAll('#card-new-form [data-nt]').length > 0"), 5000, '新增卡片');
  assert.deepEqual(await J("[...document.querySelectorAll('#card-new-form button[data-nt][aria-pressed]:not([data-nc-tpl])')].map(b => b.textContent.trim())"), ['工作', '決策', '人的紀錄']);
  assert.deepEqual(await J("[...document.querySelector('#card-new-form').status.options].map(x => x.value)"), ['待處理', '進行中']);
  await shot('04-新增卡片-1280');
  await cdp('Page.navigate', { url: BASE + '/p/main/work' });
  await until(() => js(`!!document.querySelector('[data-card="${ids['金流帳號']}"]')`), 10000, '回工作頁');
  await js(`document.querySelector('[data-card="${ids['金流帳號']}"]').click(); true`);
  await until(() => js("!!document.querySelector('.drawer .st-menu')"), 8000, '卡片詳情');
  assert.deepEqual(await J("[...document.querySelectorAll('.st-list [data-act=\"set-st\"]')].map(b => b.textContent)"), ['待處理', '進行中', '等確認', '已完成']);
  for (const w of ['受阻', '阻塞', '待整理', '待驗證']) assert.ok(!(await js('document.querySelector("#card-drawer").innerText')).includes(w), '詳情沒有「' + w + '」');
  assert.deepEqual(await J("(() => { const e = document.querySelector('.dmeta .cwho.bad'); return [document.querySelector('.dmeta').innerText.trim(), getComputedStyle(e).color]; })()"), ['卡住：等廠商給帳號', 'rgb(153, 27, 27)'], '詳情的卡住也是紅字');
  await shot('05-卡片詳情-1280');
  await js("document.querySelector('.drawer [data-act=\"edit\"]').click(); true");
  await until(() => js("!!document.querySelector('#card-edit')"), 5000, '編輯');
  assert.equal(await js("document.querySelector('#card-edit').type.value"), '阻塞', '舊的阻塞卡編輯時類型不變');
  assert.equal(await js("document.querySelector('#card-edit').type.selectedOptions[0].textContent"), '工作');

  // 以前存的篩選：待整理→待處理、阻塞→工作、紀錄拿掉
  await js("localStorage.setItem('aigile-switch-work-flt', JSON.stringify({ 預設專案: { owners: [], types: ['阻塞', '人類紀錄'], sts: ['待整理', '受阻'], time: '' } })); true");
  await cdp('Page.navigate', { url: BASE + '/p/main/work' });
  await until(() => js("!!document.querySelector('#work-flt-applied .flt-chip')"), 10000, '舊篩選還在');
  assert.deepEqual(await J("[...document.querySelectorAll('#work-flt-applied .flt-chip')].map(e => e.textContent.replace('×', '').trim())"), ['狀態：待處理、卡住', '類型：工作']);
  await js("localStorage.removeItem('aigile-switch-work-flt'); true");

  // 專案首頁的等確認＝看板等確認那一欄
  await cdp('Page.navigate', { url: BASE + '/p/main/overview' });
  await until(() => js("document.querySelectorAll('.overview-stats strong').length === 4"), 15000, '專案首頁');
  const nCol = (await ok(o.token, '/api/cards?limit=1&counts=1')).counts.byColumn['預設專案'];
  assert.deepEqual(await J("[...document.querySelectorAll('.overview-stats > div')].slice(2).map(d => d.firstChild.textContent + ' ' + d.querySelector('strong').textContent)"), [`等確認 ${nCol['待確認']}`, `卡住 ${nCol['受阻']}`]);
  await shot('06-專案首頁-1280');
  // 英文
  await js("localStorage.setItem('aigile-lang', 'en'); true");
  await cdp('Page.navigate', { url: BASE + '/p/main/work' });
  await until(() => js("!!document.querySelector('[data-view=\"B\"]')"), 10000, '英文');
  await js("document.querySelector('[data-view=\"B\"]').click(); true");
  await until(() => js("document.querySelector('.bcol-head b')?.textContent === 'To do'"), 5000, '英文欄名');
  assert.deepEqual(await J("[...document.querySelectorAll('.bcol-head b')].map(b => b.textContent)"), ['To do', 'In progress', 'Blocked', 'In review', 'Done']);
  await shot('07-看板英文-1280');
  console.log('card-columns-ui-test：全部通過');
} finally { await kit.stop(); }
