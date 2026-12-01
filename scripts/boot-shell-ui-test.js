// 畫面測試：開頁外框先出、訊息後補
// A. 訊息慢 2.5 秒時：左側選單、頂欄、輸入區先出，訊息區是灰色佔位（不是「還沒有訊息」），還不能送出；到了補上、捲到最底、外框不跳位
// B. 總覽：專案清單不等訊息，「最後動態」後補、位置不動；「要你處理」等訊息到了才畫（不先畫出已回覆的按鈕）
// C. 訊息載入失敗：外框留著、說明原因、可重新載入，不登出；Token 失效回登入頁；AI Token 照舊說明；舊登入碼照舊換成裝置登入
// D. 1280／375 都一樣，不橫向捲動
// 用法：node scripts/boot-shell-ui-test.js（截圖：BOOT_SHELL_SHOTS=資料夾；找不到 Chrome／Edge 就略過）
import './test-home.mjs';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { startKit, findBrowser, until, sleep } from './browser-kit.js';

if (!findBrowser()) { console.log('boot-shell-ui-test：略過（找不到 Chrome／Edge）'); process.exit(0); }
const kit = await startKit('bootshell');
const PJ = '預設專案', ROOT = '/p/main/';
try {
  const { call } = kit;
  const lin = (await call(null, '/api/join', 'POST', { name: '林小安', role: 'PO' })).body, L = lin.participant.participantId;
  const ai = (await call(lin.token, '/api/my-ais', 'POST', { projects: [PJ], roleKey: 'PG', role: 'PG', name: '程式助手', duties: 'x', style: 'x', autonomy: 'x', mustConfirm: 'x', handoff: 'x' })).body;
  const tok = kit.aiToken(ai.participantId);
  for (let i = 0; i < 30; i++) await call(tok, '/api/messages', 'POST', { requestId: 'm' + i, project: PJ, text: `[進度] 第 ${i} 則訊息`, audience: 'all' });
  const ask = (await call(tok, '/api/messages', 'POST', { requestId: 'ask', project: PJ, text: '[需確認] 要上線嗎\n\n選項：\nA. 上\nB. 不上', recipientIds: [L], replyFrom: [L] })).body;
  const askId = ask.messageId || ask.message.messageId;

  const { js, login, cdp } = await kit.browser(1280, 900);
  const J = async code => JSON.parse(await js(`JSON.stringify(${code})`));
  const size = (w, h) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
  const shot = async name => { if (!process.env.BOOT_SHELL_SHOTS) return; fs.mkdirSync(process.env.BOOT_SHELL_SHOTS, { recursive: true }); fs.writeFileSync(path.join(process.env.BOOT_SHELL_SHOTS, name + '.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); };
  // 在網頁任何程式之前，把第一批訊息弄慢或弄壞（window.__slow 由 sessionStorage 帶）
  await cdp('Page.enable');
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { const of = window.fetch; window.__msgDone = false; window.fetch = (u, o) => { const s = String(u), mode = sessionStorage.getItem('slow') || '';
    if (/^(slow|fail)-team$/.test(mode) && s.startsWith('/api/team')) return new Promise(r => setTimeout(r, 1000)).then(() => of(u, o)).then(x => { setTimeout(() => { window.__teamDone = true; }, 200); return x; });
    if (!/^\\/api\\/messages\\?limit/.test(s) || (o && o.method && o.method !== 'GET')) return of(u, o);
    if (mode.startsWith('fail')) return Promise.resolve(new Response(JSON.stringify({ error: { code: 'X', message: localStorage.getItem('aigile-lang') === 'en' ? 'simulated server error' : '模擬伺服器錯誤' } }), { status: 500 }));
    if (mode === 'offline') return Promise.reject(new TypeError('Failed to fetch'));
    if (!mode.startsWith('slow')) return of(u, o);
    return new Promise(r => setTimeout(r, 2500)).then(() => of(u, o)).then(x => { window.__msgDone = true; return x; }); }; })();` });
  const open = async (mode, url, w = 1280, h = 900) => {
    await size(w, h);
    await login(lin.token, '/');
    await js(`sessionStorage.setItem('slow', '${mode}'); location.href = '${url}'; true`);
    await sleep(150);
  };
  const shellUp = () => until(() => js("document.readyState !== 'loading' && !!document.querySelector('#app') && !document.querySelector('#app').hidden && document.querySelector('#boot').hidden && performance.getEntriesByName('aigile:shell').length > 0"), 8000, '外框');
  const boxes = () => J(`(() => { const r = s => { const e = [...document.querySelectorAll(s)].find(x => x.offsetParent); if (!e) return null; const b = e.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map(Math.round); }; return { side: r('#desktop-navigation'), top: r('.topbar, .m-top, header'), composer: r('.composer'), messages: r('#messages') }; })()`);

  // ---------- A、D 訊息頁 ----------
  for (const [w, h] of [[1280, 900], [375, 800]]) {
    await open('slow', ROOT + 'messages', w, h);
    await shellUp();
    assert.equal(await js('window.__msgDone'), false, `${w} 外框出現時訊息還沒到`);
    const a = await J("({ skel: document.querySelectorAll('#messages .skel-card').length, busy: document.querySelector('#messages').getAttribute('aria-busy'), text: document.querySelector('#messages').innerText, pj: document.body.innerText.includes('預設專案') })");
    assert.ok(a.skel >= 3 && a.busy === 'true' && a.pj, `${w} 外框與佔位：${JSON.stringify(a)}`);
    assert.ok(!/還沒有訊息|最近沒有訊息/.test(a.text), `${w} 不先說沒有訊息`);
    const before = await boxes();
    await shot(`外框-${w}`);
    await js("(() => { const i = document.querySelector('#input'); i.value = '太早送'; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#send').click(); return true; })()");
    await sleep(200);
    assert.equal(kit.get("SELECT COUNT(*) AS n FROM messages WHERE text LIKE '%太早送%'").n, 0, `${w} 還沒載好不能送`);
    assert.equal(await js("document.querySelector('#input').value"), '太早送', `${w} 打的字還在`);
    await js("(() => { const i = document.querySelector('#input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()");
    await until(() => js(`!!document.querySelector('#msg-${askId}')`), 10000, w + ' 訊息補上');
    await sleep(300);
    const b = await J("(() => { const m = document.querySelector('#messages'); return { skel: document.querySelectorAll('#messages .skel').length, busy: m.hasAttribute('aria-busy'), bottom: m.scrollHeight - m.scrollTop - m.clientHeight, x: document.documentElement.scrollWidth > innerWidth + 1 }; })()");
    assert.ok(b.skel === 0 && !b.busy && b.bottom < 40 && !b.x, `${w} 補上、捲到最底：${JSON.stringify(b)}`);
    const after = await boxes();
    for (const k of ['side', 'top', 'composer']) assert.deepEqual(after[k], before[k], `${w} ${k} 不跳位`);
    assert.equal(after.messages?.[1], before.messages?.[1], `${w} 訊息區上緣不跳位`);
  }

  // ---------- B 總覽、要你處理 ----------
  await open('slow', '/');
  await shellUp();
  await until(() => js("!!document.querySelector('.hub-tabs, [data-hub-choice=\"tab\"]')"), 2000, '總覽不等訊息');
  assert.equal(await js('window.__msgDone'), false, '總覽出現時訊息還沒到');
  await js("document.querySelector('[data-hub-choice=\"tab\"][data-value=\"projects\"]')?.click(); true");
  await until(() => js("document.querySelectorAll('.project-tile').length > 0"), 2000, '專案清單');
  const tile = () => J("(() => { const t = document.querySelector('.project-entry[data-proj]').closest('.project-tile'), r = t.getBoundingClientRect(); return { box: [r.left, r.top, r.width, r.height].map(Math.round), act: t.querySelector('.project-footer small').textContent, line: !!t.querySelector('.skel-line') }; })()");
  const t1 = await tile();
  await shot('總覽-1280');
  await until(() => js('window.__msgDone'), 8000, '訊息到'); await sleep(500);
  const t2 = await tile();
  assert.ok(t1.line && !/—/.test(t1.act) && !t2.line && !/—/.test(t2.act), `最後動態後補：${t1.act} → ${t2.act}`);
  assert.deepEqual(t2.box, t1.box, '專案格不跳位');
  await open('slow', ROOT + 'inbox');
  await shellUp();
  assert.equal(await js("document.querySelectorAll('#page-work [data-conf-row]').length"), 0, '要你處理等訊息');
  assert.ok(await js("document.querySelectorAll('#page-work .skel-card').length") > 0, '要你處理先放佔位');
  await until(() => js(`!!document.querySelector('[data-conf-row="${askId}"] [data-q-opt]')`), 10000, '要你處理補上');
  // 團隊資料比卡片晚到、但比訊息早到：也不能先畫
  await open('slow-team', ROOT + 'inbox');
  await until(() => js('window.__teamDone === true'), 8000, '團隊資料到');
  assert.deepEqual(await J("({ msg: window.__msgDone, rows: document.querySelectorAll('#page-work [data-conf-row]').length, skel: document.querySelectorAll('#page-work .skel-card').length > 0 })"), { msg: false, rows: 0, skel: true }, '團隊資料先到也等訊息');
  await until(() => js(`!!document.querySelector('[data-conf-row="${askId}"] [data-q-opt]')`), 10000, '訊息到了照樣補上');
  await open('slow', ROOT + 'work');
  await shellUp();
  await until(() => js("!!document.querySelector('#work-body')"), 2000, '看板不等訊息');
  assert.equal(await js('window.__msgDone'), false, '看板出現時訊息還沒到');

  // ---------- C 失敗、Token ----------
  await open('offline', ROOT + 'messages');
  await until(() => js("/網路斷了，連上後按重新載入/.test(document.querySelector('#messages')?.innerText || '') && !/Failed to fetch/.test(document.body.innerText)"), 8000, '斷線寫白話');
  await js("sessionStorage.setItem('slow', ''); true");
  await open('fail', ROOT + 'inbox');
  await until(() => js("/模擬伺服器錯誤/.test(document.querySelector('#page-work')?.innerText || '') && !!document.querySelector('#page-work [data-msg-reload]')"), 8000, '要你處理也說明失敗');
  await js("sessionStorage.setItem('slow', ''); true");
  await open('fail-team', ROOT + 'inbox');
  await until(() => js('window.__teamDone === true'), 8000, '團隊資料到');
  assert.ok(await js("/模擬伺服器錯誤/.test(document.querySelector('#page-work')?.innerText || '') && !!document.querySelector('#page-work [data-msg-reload]') && !document.querySelector('#page-work [data-conf-row]')"), '訊息沒載到：團隊資料後到也留著說明');
  await js("sessionStorage.setItem('slow', ''); true");
  await open('fail', ROOT + 'messages');
  await until(() => js("/模擬伺服器錯誤/.test(document.querySelector('#messages')?.innerText || '') && !!document.querySelector('[data-msg-reload]')"), 8000, '失敗說明');
  await shot('失敗-1280');
  await js("localStorage.setItem('aigile-lang', 'en'); location.reload(); true"); await sleep(600);
  await until(() => js("document.documentElement.lang === 'en' && /Couldn't load messages/.test(document.querySelector('#messages')?.innerText || '')"), 8000, '英文失敗說明');
  assert.equal(await js("document.querySelector('[data-msg-reload]').textContent"), 'Reload');
  await shot('失敗-1280-en');
  await js("localStorage.setItem('aigile-lang', 'zh'); true");
  assert.ok(await js("!document.querySelector('#app').hidden && !!localStorage.getItem('aigile-switch-token')"), '外框留著、沒有登出');
  await js("sessionStorage.setItem('slow', ''); document.querySelector('[data-msg-reload]').click(); true");
  await until(() => js(`!!document.querySelector('#msg-${askId}')`), 10000, '重新載入後正常');
  await js("localStorage.setItem('aigile-switch-token', 'bad-token'); location.reload(); true"); await sleep(500);
  await until(() => js("!document.querySelector('#join').hidden && document.querySelector('#app').hidden"), 8000, 'Token 失效回登入頁');
  assert.equal(await js("localStorage.getItem('aigile-switch-token')"), null, '失效的 Token 清掉');
  await js(`localStorage.setItem('aigile-switch-token', ${JSON.stringify(tok)}); location.reload(); true`); await sleep(500);
  await until(() => js("/這是 AI 的 Token/.test(document.querySelector('#token-error').textContent) && document.querySelector('#app').hidden"), 8000, 'AI Token 照舊說明');
  await js(`localStorage.setItem('aigile-switch-token', ${JSON.stringify(lin.token)}); location.href = '${ROOT}messages'; true`);
  await until(() => js(`!!document.querySelector('#msg-${askId}')`), 10000, '舊登入碼');
  assert.notEqual(await js("localStorage.getItem('aigile-switch-token')"), lin.token, '舊登入碼換成這台裝置的登入');
  console.log('boot-shell-ui-test：全部通過');
} catch (e) {
  console.error('boot-shell-ui-test 失敗：', e.message);
  process.exitCode = 1;
} finally {
  await kit.stop();
}
