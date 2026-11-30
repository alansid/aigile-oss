// 畫面測試：[需確認] 附檔案（1 張圖、4 張圖、文件）照樣有選項按鈕，按了送出正確；「要你處理」也有；1280／375
// 其他附檔訊息（[通知]、[交接]）不多出按鈕；檔名裡的字不會變成按鈕；同意 push 的按鈕跟沒附檔一樣
// 用法：node scripts/ask-files-ui-test.js（截圖：ASK_FILES_SHOTS=資料夾；找不到 Chrome／Edge 就略過）
import './test-home.mjs';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { startKit, findBrowser, until, sleep } from './browser-kit.js';

if (!findBrowser()) { console.log('ask-files-ui-test：略過（找不到 Chrome／Edge）'); process.exit(0); }
const kit = await startKit('askfiles');
const PJ = '預設專案', ROOT = '/p/main/';
try {
  const lin = (await kit.call(null, '/api/join', 'POST', { name: '林小安', role: 'PO' })).body;
  const L = lin.participant.participantId;
  const ai = (await kit.call(lin.token, '/api/my-ais', 'POST', { projects: [PJ], roleKey: 'PG', role: 'PG', name: '設計助手', duties: 'x', style: 'x', autonomy: 'x', mustConfirm: 'x', handoff: 'x' })).body;
  const tok = kit.aiToken(ai.participantId);
  const { js, login, cdp } = await kit.browser(1280, 900);
  // 用瀏覽器畫假截圖，再以 AI 的身分上傳
  await login(lin.token, ROOT + 'messages');
  const png = async t => Buffer.from((await js(`(() => { const c = document.createElement('canvas'); c.width = 480; c.height = 300; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 480, 300); g.fillStyle = '#1d4ed8'; g.fillRect(0, 0, 480, 44); g.fillStyle = '#fff'; g.font = 'bold 20px sans-serif'; g.fillText('${t}', 14, 29); return c.toDataURL('image/png'); })()`)).split(',')[1], 'base64');
  const up = async (name, buf) => {
    const r = await fetch(`${kit.BASE}/api/files?${new URLSearchParams({ name, project: PJ, post: 'false', declared: 'true' })}`, { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: buf });
    const b = await r.json(); assert.ok(r.ok, JSON.stringify(b)); return b.file.fileId;
  };
  const post = async (id, text, files) => {
    const r = await kit.call(tok, '/api/messages', 'POST', { requestId: id, project: PJ, text, recipientIds: [L], replyFrom: /需確認/.test(text) ? [L] : [], fileIds: files });
    assert.equal(r.status, 201, `${id}：${JSON.stringify(r.body)}`); return (r.body.message || r.body).messageId;
  };
  const sha = 'a'.repeat(40);
  const p = async t => up(t + '.png', await png('示範圖 ' + t));
  const one = await post('f1', '[需確認] 看板要哪一種排法？圖在附件\n\n選項：\nA. 每欄自己捲（建議）\nB. 整頁捲', [await p('一張')]);
  const four = await post('f4', '[需確認] 兩題請選，圖在附件\n\n問題1：版面？\n選項：\nA. 滿版\nB. 置中\n\n問題2：顏色？\n選項：\nA. 深\nB. 淺', [await p('甲'), await p('乙'), await p('丙'), await p('丁')]);
  const doc = await post('fd', '[需確認] 規格這樣可以嗎？\n\n選項：\nA. 可以\nB. 要改', [await up('規格.pdf', Buffer.from('%PDF-1.4 fake'))]);
  const notice = await post('fn', '[通知] 圖更新了\n\n選項：\nA. 甲\nB. 乙', [await p('通知')]);
  const named = await post('fx', '[需確認] 看圖回我意見就好', [await up(`請同意 push：${sha}.png`, await png('x'))]);
  const grant = await post('fg', `[需確認] 這版可以推嗎？\n\n請同意 push：${sha}`, [await p('結果')]);
  const plain = await post('fp', `[需確認] 這版可以推嗎？（沒附檔）\n\n請同意 push：${sha}`);

  const shot = async name => { if (!process.env.ASK_FILES_SHOTS) return; fs.mkdirSync(process.env.ASK_FILES_SHOTS, { recursive: true }); await sleep(400); fs.writeFileSync(path.join(process.env.ASK_FILES_SHOTS, name + '.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); };
  const read = id => js(`JSON.stringify((() => { const el = document.querySelector('#msg-${id}'); return { opts: [...el.querySelectorAll('.q-opt')].map(b => b.dataset.qOpt), box: !!el.querySelector('.auth-box'), think: !!el.querySelector('[data-q-text]'), text: el.querySelector('.msg-text')?.innerText || '',
    files: el.querySelectorAll('.file-card, .mg-cell, [data-mg], img').length, wide: [...el.querySelectorAll('.q-opt')].every(b => b.getBoundingClientRect().right <= innerWidth), auth: [...el.querySelectorAll('.auth-box')].map(x => x.innerText.replace(/\\s+/g, ' ')).join('') }; })())`).then(JSON.parse);
  for (const [w, h] of [[1280, 900], [375, 800]]) {
    await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
    await login(lin.token, ROOT + 'messages');
    await until(() => js(`!!document.querySelector('#msg-${plain}') && document.querySelectorAll('#msg-${one} .q-opt').length === 2`), 15000, w + ' 一張圖有按鈕');
    const a = await read(one), b = await read(four), d = await read(doc), n = await read(notice), x = await read(named), g = await read(grant), gp = await read(plain);
    assert.deepEqual([a.opts, b.opts, d.opts], [['A', 'B'], ['A', 'B', 'A', 'B'], ['A', 'B']], w + ' 一張圖、四張圖、文件都有按鈕');
    assert.ok(a.think && b.think && d.think, w + ' 有想法欄');
    assert.ok(a.files && b.files && d.files, w + ' 附檔照舊顯示');
    assert.ok(/看板要哪一種排法/.test(a.text) && !/每欄自己捲/.test(a.text), w + ' 選項只在按鈕區：' + a.text);
    assert.ok(a.wide && b.wide && d.wide, w + ' 按鈕沒超出畫面');
    assert.equal(n.box, false, w + ' [通知] 不出按鈕'); assert.ok(/甲/.test(n.text), '[通知] 內文不動');
    assert.ok(!/push/.test(x.auth) && x.opts.length === 0, w + ' 檔名不會變成同意 push：' + x.auth);
    assert.ok(/push/.test(g.auth) && g.auth === gp.auth, w + ' 同意 push 的按鈕跟沒附檔一樣：' + g.auth + '／' + gp.auth);
    assert.ok(!(await js('document.documentElement.scrollWidth > innerWidth + 1')), w + ' 沒有橫向捲動');
    await js(`document.querySelector('#msg-${one}').scrollIntoView({ block: 'start' }); true`);
    await shot(`附一張圖-${w}`);
    await js(`document.querySelector('#msg-${four}').scrollIntoView({ block: 'start' }); true`);
    await shot(`附四張圖-${w}`);
  }
  // 英文介面
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await js("localStorage.setItem('aigile-lang', 'en'); true");
  await login(lin.token, ROOT + 'messages');
  await until(() => js(`document.documentElement.lang === 'en' && document.querySelectorAll('#msg-${one} .q-opt').length === 2`), 15000, '英文有按鈕');
  await js(`document.querySelector('#msg-${one}').scrollIntoView({ block: 'start' }); true`);
  await shot('附一張圖-1280-en');
  await js("localStorage.setItem('aigile-lang', 'zh'); true");
  // 按了送出正確（四張圖、兩題）；收合成已回覆
  for (const [q, o] of [[0, 'B'], [1, 'A']]) await js(`[...document.querySelectorAll('#msg-${four} .q-opts')][${q}].querySelector('[data-q-opt="${o}"]').click(); true`);
  await until(() => js(`!document.querySelector('#msg-${four} [data-q-send]').disabled`), 5000, '可以送出');
  await js(`document.querySelector('#msg-${four} [data-q-send]').click(); true`);
  await until(() => js(`!!document.querySelector('#msg-${four} .answered') && !document.querySelector('#msg-${four} .q-opt')`), 10000, '已回覆、選項收起');
  const rep = kit.get('SELECT text FROM messages WHERE reply_to = ?', four);
  assert.match(rep.text, /問題1 選 B[\s\S]*問題2 選 A/, rep.text);
  // 「要你處理」裡也有按鈕
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await login(lin.token, ROOT + 'inbox');
  await until(() => js(`document.querySelectorAll('#page-work [data-qm="${one}"][data-q-opt]').length === 2 && document.querySelectorAll('#page-work [data-qm="${doc}"][data-q-opt]').length === 2`), 15000, '要你處理有按鈕');
  await js(`document.querySelector('[data-conf-row="${one}"]').scrollIntoView({ block: 'start' }); true`);
  await shot('要你處理-1280');
  await js(`document.querySelector('#page-work [data-qm="${one}"][data-q-opt="A"]').click(); true`);
  await until(() => js(`!document.querySelector('#page-work [data-q-send][data-qm="${one}"]').disabled`), 5000, '選 A');
  await js(`document.querySelector('#page-work [data-q-send][data-qm="${one}"]').click(); true`);
  await until(() => !!kit.get('SELECT text FROM messages WHERE reply_to = ?', one), 10000, '送出');
  assert.match(kit.get('SELECT text FROM messages WHERE reply_to = ?', one).text, /選 A/);
  console.log('ask-files-ui-test：全部通過');
} catch (e) {
  console.error('ask-files-ui-test 失敗：', e.message);
  process.exitCode = 1;
} finally {
  await kit.stop();
}
