// 畫面測試：選項寫在同一行、加項目符號、「A（建議）：」也要有按鈕，內文不重複選項，按了送得出去；說明列點不出按鈕；含英文介面
// 用法：node scripts/option-formats-ui-test.js（截圖：OPTION_SHOTS=資料夾；找不到 Chrome／Edge 就略過）
import './test-home.mjs';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { startKit, findBrowser, until, sleep } from './browser-kit.js';

if (!findBrowser()) { console.log('option-formats-ui-test：略過（找不到 Chrome／Edge）'); process.exit(0); }
const kit = await startKit('optfmt');
try {
  const lin = (await kit.call(null, '/api/join', 'POST', { name: '林小安', role: 'PO' })).body;
  const L = lin.participant.participantId;
  const ai = (await kit.call(lin.token, '/api/my-ais', 'POST', { projects: ['預設專案'], roleKey: 'PG', role: 'PG', name: '程式助手', duties: 'x', style: 'x', autonomy: 'x', mustConfirm: 'x', handoff: 'x' })).body;
  const tok = kit.aiToken(ai.participantId);
  const ask = async (id, text) => {
    const r = await kit.call(tok, '/api/messages', 'POST', { requestId: id, project: '預設專案', text, recipientIds: [L], replyFrom: [L] });
    assert.equal(r.status, 201, `${id} 應該放行：${JSON.stringify(r.body)}`);
    return (r.body.message || r.body).messageId;
  };
  const inline = await ask('q1', '[需確認] 搜尋做好了，請驗收\n\n選項：A. 通過 B. 退回');
  const bullets = await ask('q2', '[需確認] 流程要不要放寬\n\n- 步驟沒有說明欄\n- 負責人只能選一個\n\n選項：\n- A（建議）：放寬五項\n- **B**：先做兩項');
  const notes = await ask('q3', '[需確認] 兩案差別，同意就照第一案\n- A：快，但要停機\n- B：慢');

  const { js, login, cdp } = await kit.browser(1280, 900);
  const shot = async name => {
    if (!process.env.OPTION_SHOTS) return;
    fs.mkdirSync(process.env.OPTION_SHOTS, { recursive: true });
    await sleep(350);
    const r = await cdp('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(process.env.OPTION_SHOTS, name + '.png'), Buffer.from(r.result?.data || r.data, 'base64'));
  };
  const read = id => js(`JSON.stringify((() => { const el = document.querySelector('#msg-${id}'); return { opts: [...el.querySelectorAll('.q-opt')].map(b => b.dataset.qOpt + '=' + b.querySelector('b + span').textContent + (b.classList.contains('rec') ? '*' : '')), body: (el.querySelector('.msg-body, .msg-text, .md') || el).innerText, wide: [...el.querySelectorAll('.q-opt')].every(b => b.getBoundingClientRect().right <= innerWidth) }; })())`).then(JSON.parse);

  for (const [w, h, lang] of [[1280, 900, 'en'], [1280, 900, 'zh'], [375, 800, 'zh']]) {
    await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
    await login(lin.token, '/p/main/messages');
    await js(`localStorage.setItem('aigile-lang', '${lang}'); window.__stale = 1; location.reload(); true`);
    await until(() => js('!window.__stale'), 20000, '換成新頁面');
    await until(() => js(`document.querySelectorAll('#msg-${inline} .q-opt').length === 2 && document.querySelectorAll('#msg-${bullets} .q-opt').length === 2`), 15000, w + ' 兩則都有按鈕');
    const a = await read(inline), b = await read(bullets);
    assert.deepEqual(a.opts, ['A=通過', 'B=退回'], w + ' 同一行連寫');
    assert.deepEqual(b.opts, ['A=放寬五項*', 'B=先做兩項'], w + ' 項目符號，A 標建議');
    assert.ok(a.wide && b.wide, w + ' 按鈕沒超出畫面');
    assert.equal(await js(`document.querySelectorAll('#msg-${notes} .q-opt').length`), 0, w + ' 說明列點沒有變按鈕');
    assert.ok(!(await js('document.documentElement.scrollWidth > innerWidth + 1')), w + ' 沒有橫向捲動');
    await js(`document.querySelector('#msg-${inline}').scrollIntoView({ block: 'start' }); true`);
    await shot(`options-${w}-${lang}`);
  }
  // 按 B 送出：回覆是「選 B」，卡在原訊息下
  await js(`document.querySelector('[data-q-opt="B"][data-qm="${inline}"]').click(); true`);
  await until(() => js(`document.querySelector('[data-q-send][data-qm="${inline}"]')?.textContent.trim() === '選 B 並送出'`), 5000, '選了 B');
  await js(`document.querySelector('[data-q-send][data-qm="${inline}"]').click(); true`);
  await until(() => js(`/退回/.test(document.querySelector('#msg-${inline} .answered')?.textContent || '')`), 10000, '已回覆標出選的是退回');
  const rep = kit.get('SELECT text FROM messages WHERE reply_to = ?', inline);
  assert.match(rep.text, /^\[回覆\] 選 B$/, rep.text);
  await shot('answered-375');
  console.log('option-formats-ui-test：全部通過');
} catch (e) {
  console.error('option-formats-ui-test 失敗：', e.message);
  process.exitCode = 1;
} finally {
  await kit.stop();
}
