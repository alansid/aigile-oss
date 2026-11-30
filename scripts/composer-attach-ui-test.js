// 畫面測試：群組上傳不跳視窗——附件放在輸入框上面，跟文字一起送
// A. 📎／貼上／拖檔／文件頁「上傳」都進附件格、不開視窗；文件頁會回訊息頁
// B. 跟文字一起送：@ 對象、回覆哪則、專案照舊；只有附件也能送；全部超過 2 MB 時擋下並說原因
// C. 送失敗：文字、附件都還在，重試不重傳已上傳的；切換頁面附件還在
// D. 1280／375 不橫向捲動
// 用法：node scripts/composer-attach-ui-test.js（截圖：COMPOSER_ATTACH_SHOTS=資料夾）
import './test-home.mjs';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { startKit, findBrowser, until, sleep } from './browser-kit.js';

if (!findBrowser()) { console.log('composer-attach-ui-test：略過（找不到 Chrome／Edge）'); process.exit(0); }
const kit = await startKit('compatt');
try {
  const { call } = kit;
  const join = async (name, role) => (await call(null, '/api/join', 'POST', { name, role })).body;
  const lin = await join('林小安', 'PO'), chen = await join('陳大文', 'PG');
  const CHEN = chen.participant.participantId;
  await call(lin.token, `/api/participants/${CHEN}/projects`, 'PUT', { projects: ['預設專案'] });
  const first = (await call(chen.token, '/api/messages', 'POST', { project: '預設專案', requestId: 'ca_0', text: '搜尋框會吃字，麻煩截圖給我。', audience: 'all' })).body;
  const firstId = first.messageId || first.message.messageId;

  const { js, login, cdp } = await kit.browser(1280, 900);
  const J = async code => JSON.parse(await js(`JSON.stringify(${code})`));
  const size = (w, h) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 });
  const shot = async name => { if (!process.env.COMPOSER_ATTACH_SHOTS) return; fs.mkdirSync(process.env.COMPOSER_ATTACH_SHOTS, { recursive: true }); await sleep(350); fs.writeFileSync(path.join(process.env.COMPOSER_ATTACH_SHOTS, name + '.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); };
  const helpers = `(() => {
    window.__png = (name, col = '#1d4ed8') => new Promise(res => { const c = document.createElement('canvas'); c.width = 480; c.height = 300; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 480, 300); g.fillStyle = col; g.fillRect(0, 0, 480, 44); g.fillStyle = '#fff'; g.font = 'bold 20px sans-serif'; g.fillText('示範系統（假資料）', 14, 29); c.toBlob(b => res(new File([b], name, { type: 'image/png' })), 'image/png'); });
    window.__pick = files => { const dt = new DataTransfer(); files.forEach(f => dt.items.add(f)); const i = document.querySelector('#file-input'); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); return true; };
    window.__paste = files => { const dt = new DataTransfer(); files.forEach(f => dt.items.add(f)); document.querySelector('#input').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); return true; };
    window.__drop = files => { const dt = new DataTransfer(); files.forEach(f => dt.items.add(f)); document.querySelector('#page-messages').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); return true; };
    window.__type = t => { const i = document.querySelector('#input'); i.value = t; i.dispatchEvent(new Event('input', { bubbles: true })); return true; };
    if (!window.__of) { window.__of = window.fetch; window.__ups = 0; window.__failMsg = 0; window.__failUp = 0;
      window.fetch = (u, o) => { const s = String(u); if (s.startsWith('/api/files?') && o?.method === 'POST') { window.__ups++; if (window.__failUp && window.__ups === window.__failUp) return Promise.resolve(new Response(JSON.stringify({ error: { message: '模擬上傳失敗' } }), { status: 500 })); }
        if (s.startsWith('/api/messages') && o?.method === 'POST' && window.__failMsg-- > 0) return Promise.resolve(new Response(JSON.stringify({ error: { code: 'X', message: '模擬送出失敗' } }), { status: 500 }));
        return window.__of(u, o); }; }
    return true; })()`;
  const open = async (token, page = 'messages') => {
    await login(token, '/p/main/' + page);
    if (page === 'messages') await until(() => js("document.querySelectorAll('#messages .msg').length >= 1"), 20000, '訊息');
    await js(helpers);
  };
  const cells = () => J("[...document.querySelectorAll('.composer .up-cell .up-fn')].map(x => x.textContent.replace(/^\\d+\\. /, ''))");
  const noModal = async label => assert.equal(await js("!!document.querySelector('#modal-root .modal')"), false, label + '：不開視窗');
  const lastMine = () => call(lin.token, '/api/messages?limit=20&project=' + encodeURIComponent('預設專案')).then(r => r.body.items.filter(m => m.author.participantId === lin.participant.participantId).at(-1));
  const hscroll = () => js('document.documentElement.scrollWidth > innerWidth + 1');
  const sent = () => until(() => js("!document.querySelector('.composer .up-cell') && document.querySelector('#input').value === '' && document.querySelector('#send').textContent === '送出'"), 15000, '送完清空');

  // ---------- A 三個入口 ----------
  await open(lin.token);
  assert.equal(await js("document.querySelector('#send').disabled"), true, '沒東西不能送');
  await js("(async () => __pick([await __png('結果.png')]))()");
  await until(async () => (await cells()).length === 1, 5000, '📎 進附件格'); await noModal('📎');
  await js("(async () => __paste([await __png('x.png', '#b45309')]))()");
  await until(async () => (await cells()).length === 2, 5000, '貼上進附件格'); await noModal('貼上');
  await js("(async () => __drop([new File(['%PDF-1.4'], '會議紀錄.pdf', { type: 'application/pdf' })]))()");
  await until(async () => (await cells()).length === 3, 5000, '拖檔進附件格'); await noModal('拖檔');
  assert.ok((await cells()).includes('會議紀錄.pdf'), 'pdf 也在');
  await js("__type('@陳大文 這是結果')");
  await shot('1280-附件格');
  assert.ok(!(await hscroll()), 'D 1280 不橫向捲動');
  // C 切換頁面還在
  await js("document.querySelector('[data-nav=\"work\"]').click(); true");
  await until(() => js("document.querySelector('#page-messages').hidden"), 5000, '切到看板');
  await js("document.querySelector('[data-nav=\"messages\"]').click(); true");
  await until(() => js("!document.querySelector('#page-messages').hidden"), 5000, '切回訊息');
  assert.equal((await cells()).length, 3, 'C 切換頁面附件還在');
  // C 第 2 個檔上傳失敗 → 重試只傳剩下的；發文失敗 → 重試不重傳
  await js('__ups = 0; __failUp = 2; true');
  await js("document.querySelector('#send').click(); true");
  await until(() => js("/上傳失敗：.*模擬上傳失敗.*文字和附件都還在/.test(document.querySelector('#composer-error').textContent) && !document.querySelector('#composer-error').hidden"), 8000, '上傳失敗說明');
  assert.equal((await cells()).length, 3, 'C 失敗後附件還在');
  assert.equal(await js("document.querySelector('#input').value"), '@陳大文 這是結果', 'C 失敗後文字還在');
  assert.equal(await js("!document.querySelector('#send').disabled && !document.querySelector('#input').readOnly"), true, 'C 可以再按一次');
  await shot('1280-上傳失敗');
  await js('__failUp = 0; __ups = 0; __failMsg = 1; true');
  await js("document.querySelector('#send').click(); true");
  await until(() => js("/送出失敗：.*模擬送出失敗/.test(document.querySelector('#composer-error').textContent)"), 8000, '發文失敗說明');
  assert.equal(await js('__ups'), 2, 'C 重試只上傳還沒傳的 2 個');
  await js('__ups = 0; true');
  await js("document.querySelector('#send').click(); true");
  await sent();
  assert.equal(await js('__ups'), 0, 'C 發文重試不重傳');
  let m = await lastMine();
  assert.equal(m.files.length, 3, 'B 一則三個檔'); assert.match(m.text, /^@陳大文 這是結果/);
  assert.deepEqual(m.recipients.map(r => r.participantId), [CHEN], 'B @ 對象照舊');
  assert.equal(m.project, '預設專案', 'B 專案照舊');
  assert.equal((await call(chen.token, '/api/notifications')).body.items.filter(n => n.messageId === m.messageId).length, 1, 'B 只通知一次');

  // ---------- B 回覆某一則、只有附件 ----------
  await js(`document.querySelector('#msg-${firstId} [data-reply]').click(); true`);
  await until(() => js("!document.querySelector('#reply-bar').hidden"), 5000, '回覆列');
  await js("(async () => __pick([await __png('只有附件.png')]))()");
  await until(async () => (await cells()).length === 1, 5000, '一個附件');
  assert.equal(await js("document.querySelector('#send').disabled"), false, 'B 只有附件也能送');
  await js("document.querySelector('#send').click(); true");
  await sent();
  m = await lastMine();
  assert.equal(m.replyToMessageId, firstId, 'B 回覆那一則'); assert.equal((m.files || [m.file]).length, 1);
  assert.equal(await js("document.querySelector('#reply-bar').hidden"), true, 'B 送完收起回覆列');
  // 全部超過 2 MB：擋下、說原因，文字不會自己送出
  await js("__pick([new File([new Uint8Array(2.2 * 1048576)], '太大.png', { type: 'image/png' })])");
  await js("__type('這張太大')");
  await js("document.querySelector('#send').click(); true");
  await until(() => js("/附件都不能上傳/.test(document.querySelector('#composer-error').textContent)"), 5000, '說明原因');
  assert.equal(await js("document.querySelector('#input').value"), '這張太大', '文字還在、沒有自己送出');
  await js("document.querySelector('.composer [data-up-rm]').click(); __type(''); true");

  // ---------- A 文件頁「上傳」回訊息頁 ----------
  await open(lin.token, 'files');
  await until(() => js("!!document.querySelector('[data-files-tab=\"att\"]')"), 15000, '文件頁');
  await js("document.querySelector('[data-files-tab=\"att\"]').click(); true");
  await until(() => js("!!document.querySelector('#files-up')"), 8000, '訊息附件分頁');
  await js("__pick([new File(['筆記'], '筆記.txt', { type: 'text/plain' })])");
  await until(() => js("!document.querySelector('#page-messages').hidden && document.querySelectorAll('.composer .up-cell').length === 1"), 8000, '回到訊息頁、帶著附件');
  await noModal('文件頁上傳');
  // ---------- D 手機 375 ----------
  await size(375, 800);
  await open(lin.token);
  await js("(async () => __pick([await __png('1.png'), await __png('2.png', '#b45309'), await __png('3.png', '#0f766e'), await __png('4.png', '#7c3aed')]))()");
  await until(async () => (await cells()).length === 4, 5000, '手機 4 張');
  assert.ok(!(await hscroll()), 'D 375 不橫向捲動');
  assert.ok(await js("document.querySelector('.composer').getBoundingClientRect().bottom <= innerHeight + 1 && document.querySelector('#messages').clientHeight > 200"), 'D 375 輸入區在畫面內、訊息還看得到');
  assert.ok(await js("(() => { const m = document.querySelector('.composer .up-multi'), t = document.querySelector('.composer .up-ttl').getBoundingClientRect(); return t.bottom <= m.getBoundingClientRect().bottom && m.scrollHeight <= m.clientHeight + 1; })()"), 'D 375 保存時間那行看得到');
  await js("__type('手機四張')");
  await shot('375-附件格');
  await js("document.querySelector('#send').click(); true");
  await sent();
  m = await lastMine();
  assert.equal(m.files.length, 4, '手機送出 4 張');
  console.log('composer-attach-ui-test：全部通過');
} catch (e) {
  console.error('composer-attach-ui-test 失敗：', e.message);
  process.exitCode = 1;
} finally {
  await kit.stop();
}
