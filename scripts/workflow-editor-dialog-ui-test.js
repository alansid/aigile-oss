// 流程編輯視窗排版（真的瀏覽器，1280；手機版不開編輯視窗，只看設定頁摘要）
// 修正前：點開關或改下拉整個視窗重畫，展開的「流程設定」收起來、捲動跳回最上面；「新增步驟」在最下面且只能加在最後；
//         「同意的人」勾選框單獨一行置中；上移／下移／移除各撐滿一整列；移除步驟、移除流程按了直接消失沒有提醒
// 測：1. 改開關後展開狀態、捲動位置都保留 2. 新增步驟在步驟清單上方、加在選的步驟後面 3. 勾選框與名字同一行靠左
//     4. 上移／下移／移除同一行、移除紅字最右 5. 移除步驟／流程用平台的確認彈窗（寫出名稱），取消就不刪；英文介面也是
// 用法：node scripts/workflow-editor-dialog-ui-test.js（找不到 Chrome／Edge 就略過；WFEDITOR_SHOTS=資料夾 可存截圖）
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { findBrowser, startKit, until } from './browser-kit.js';

if (!findBrowser()) { console.log('workflow-editor-dialog-ui-test：略過（找不到 Chrome／Edge）'); process.exit(0); }
const kit = await startKit('p512');
try {
  const join = async (name, role) => (await kit.call(null, '/api/join', 'POST', { name, role })).body;
  const owner = await join('林小安', 'PO'), other = await join('王小明', 'PO');
  const project = (await kit.call(owner.token, '/api/projects')).body.items.find(p => !p.archived);
  assert.equal((await kit.call(owner.token, `/api/participants/${other.participant.participantId}/projects`, 'PUT', { projects: [project.id] })).status, 200);
  const root = '/p/' + encodeURIComponent(project.slug) + '/settings';
  const { login, js, cdp } = await kit.browser(1280, 900);
  const shot = async name => {
    const dir = process.env.WFEDITOR_SHOTS; if (!dir) return;
    fs.mkdirSync(dir, { recursive: true });
    const { result } = await cdp('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(dir, name + '.png'), Buffer.from(result.data, 'base64'));
  };
  const q = s => JSON.stringify(s);
  const has = s => js(`!!document.querySelector(${q(s)})`);
  const click = s => js(`(() => { const e = document.querySelector(${q(s)}); if (!e) return false; e.click(); return true; })()`);
  const text = s => js(`(document.querySelector(${q(s)})?.innerText || '').replace(/\\s+/g, ' ').trim()`);
  const M = '#modal-root .workflow-form';
  // 步驟按鈕的名稱（照畫面順序）、目前選的步驟
  const stepNames = () => js(`JSON.stringify([...document.querySelectorAll('${M} button[data-step-id]')].map(b => b.firstChild.textContent.replace(/^\\d+ · /, '')))`).then(JSON.parse);
  const pickStep = name => js(`(() => { const b = [...document.querySelectorAll('${M} button[data-step-id]')].find(x => x.firstChild.textContent.replace(/^\\d+ · /, '') === ${q(name)}); if (!b) return false; b.click(); return true; })()`);
  const scroller = `[document.querySelector('#modal-root .modal-body'), document.querySelector('#modal-root .modal')].find(el => el && el.scrollHeight > el.clientHeight + 50)`;

  const open = async lang => {
    await login(owner.token, root.replace('/settings', '/messages'));
    await js(`localStorage.setItem('aigile-lang', '${lang}'); true`);
    await login(owner.token, root + '/workflow');
    await until(() => has('[data-settings-edit-workflow]'), 10000, lang + ' 流程設定頁');
    await click('[data-settings-edit-workflow]');
    await until(() => has(M), 8000, lang + ' 編輯視窗');
    await js("window.__native = 0; window.confirm = () => { window.__native++; return true; }; true"); // 不准用瀏覽器原生 confirm
    if (!await has(`${M} button[data-step-id]`)) { await click('[data-flow-template=platform]'); await until(() => has(`${M} button[data-step-id]`), 5000, '套用範本'); }
  };

  await open('zh');
  // 1. 展開「流程設定」、捲下去，再點開關：重畫後還是展開、捲動位置不變
  await js(`document.querySelector('${M} details.wf-settings').open = true; true`);
  await until(() => js(`!!(${scroller})`), 5000, '視窗可以捲動');
  await js(`(${scroller}).scrollTop = 220; true`);
  const top0 = await js(`(${scroller}).scrollTop`);
  assert.ok(top0 > 100, '先捲下去：' + top0);
  await js(`[...document.querySelectorAll('${M} details.wf-settings label.wf-switch')].find(l => l.textContent.includes('緊急流程')).querySelector('input').click(); true`);
  await until(() => js(`[...document.querySelectorAll('${M} details.wf-settings label.wf-switch')].find(l => l.textContent.includes('緊急流程'))?.querySelector('input').checked === true`), 3000, '開關有改到');
  assert.equal(await js(`document.querySelector('${M} details.wf-settings').open`), true, '點開關後「流程設定」還是展開');
  assert.ok(Math.abs(await js(`(${scroller}).scrollTop`) - top0) <= 2, '點開關後捲動位置不變');
  await js(`[...document.querySelectorAll('${M} details.wf-settings label.wf-switch')].find(l => l.textContent.includes('緊急流程')).querySelector('input').click(); true`); // 改回來

  // 2. 新增步驟在步驟清單上方，加在選的步驟後面
  assert.equal(await js(`(() => { const a = document.querySelector('${M} [data-wf-add]'), s = document.querySelector('${M} .wf-section'); return !!a && !!s && a.getBoundingClientRect().top < s.getBoundingClientRect().top; })()`), true, '新增步驟在步驟清單上方');
  assert.equal(await text(`${M} [data-wf-add]`), '＋ 新增步驟');
  assert.ok(await pickStep('提交'), '選「提交」');
  await until(() => js(`document.querySelector('${M} .wf-add-row small')?.textContent === '加在「提交」後面'`), 3000, '提示加在哪');
  await click(`${M} [data-wf-add]`);
  await until(async () => (await stepNames()).includes('新步驟'), 3000, '新增步驟');
  const names = await stepNames();
  assert.equal(names[names.indexOf('提交') + 1], '新步驟', '加在「提交」後面：' + names.join('、'));
  assert.match(await text('#modal-root aside legend'), /新步驟$/, '新步驟直接選起來');
  await shot('1280-新增步驟');

  // 3＋4. 「推主分支」要人同意：同意的人勾選框和名字同一行靠左；上移／下移／移除同一行、移除紅字最右
  assert.ok(await pickStep('推主分支'));
  await until(() => js(`document.querySelector('#modal-root aside legend')?.textContent.endsWith('推主分支')`), 3000, '選推主分支');
  await js(`[...document.querySelectorAll('#modal-root aside details')].find(d => d.querySelector('summary').textContent.includes('同意的人')).open = true; true`);
  const row = JSON.parse(await js(`JSON.stringify((() => { const l = document.querySelector('#modal-root aside label.wf-check'); const i = l.querySelector('input').getBoundingClientRect(), s = l.querySelector('span').getBoundingClientRect(), b = l.getBoundingClientRect(); return { dy: Math.abs((i.top + i.bottom) / 2 - (s.top + s.bottom) / 2), il: i.left - b.left, gap: s.left - i.right }; })())`));
  assert.ok(row.dy < 6, '勾選框和名字同一行：' + JSON.stringify(row));
  assert.ok(row.il < 4 && row.gap >= 0 && row.gap < 20, '勾選框靠左、名字緊接在後：' + JSON.stringify(row));
  const acts = JSON.parse(await js(`JSON.stringify([...document.querySelectorAll('#modal-root aside .wf-step-actions button')].map(b => { const r = b.getBoundingClientRect(); return { t: b.textContent, top: Math.round(r.top), left: r.left, w: r.width, red: getComputedStyle(b).color }; }))`));
  assert.deepEqual(acts.map(a => a.t), ['上移', '下移', '移除步驟']);
  assert.equal(new Set(acts.map(a => a.top)).size, 1, '三顆在同一行：' + JSON.stringify(acts));
  const aside = await js(`document.querySelector('#modal-root aside').getBoundingClientRect().width`);
  assert.ok(acts.every(a => a.w < aside / 2), '小按鈕，不撐滿整列');
  assert.ok(acts[2].left > acts[1].left + acts[1].w + 10, '移除在最右');
  assert.notEqual(acts[2].red, acts[0].red, '移除用紅字');
  await shot('1280-同意的人與按鈕');

  // 5. 移除步驟：平台的確認彈窗寫出名稱；取消不刪，確認才刪
  await click('#modal-root aside [data-wf-remove-step]');
  await until(() => has('.confirm-root'), 3000, '移除步驟的確認');
  assert.equal(await text('.confirm-root .confirm-msg'), '移除步驟「推主分支」？存檔前都還能取消。');
  await shot('1280-移除確認');
  await click('.confirm-root [data-close]');
  await until(() => js("!document.querySelector('.confirm-root')"), 3000);
  assert.ok((await stepNames()).includes('推主分支'), '取消就不刪');
  await click('#modal-root aside [data-wf-remove-step]');
  await until(() => has('.confirm-root'), 3000);
  await click('.confirm-root [data-ok]');
  await until(async () => !(await stepNames()).includes('推主分支'), 3000, '確認後刪掉');
  // 移除流程也要確認
  const flowName = await js(`document.querySelector('${M} nav button[aria-current="true"]').firstChild.textContent`);
  await click(`${M} [data-wf-remove-flow]`);
  await until(() => has('.confirm-root'), 3000, '移除流程的確認');
  assert.equal(await text('.confirm-root .confirm-msg'), `移除流程「${flowName}」？存檔前都還能取消。`);
  await click('.confirm-root [data-close]');
  await until(() => js("!document.querySelector('.confirm-root')"), 3000);
  assert.equal(await has(`${M} button[data-step-id]`), true, '取消就不刪流程');
  assert.equal(await js('window.__native'), 0, '沒用瀏覽器原生 confirm');

  // 英文介面
  await js("document.querySelector('#modal-root [data-close], #modal-root .modal-close')?.click(); true");
  await until(() => js("!document.querySelector('#modal-root .workflow-form') || !!document.querySelector('.confirm-root')"), 3000);
  if (await has('.confirm-root')) await click('.confirm-root [data-ok]'); // 沒存的變更：放棄
  await open('en');
  assert.equal(await text(`${M} [data-wf-add]`), '＋ Add step');
  assert.ok(await pickStep('Commit'));
  await until(() => js(`document.querySelector('${M} .wf-add-row small')?.textContent === 'Adds after "Commit"'`), 3000, 'EN 提示');
  await click('#modal-root aside [data-wf-remove-step]');
  await until(() => has('.confirm-root'), 3000, 'EN 移除確認');
  assert.equal(await text('.confirm-root .confirm-msg'), 'Remove step "Commit"? You can still cancel until you save.');
  assert.deepEqual(JSON.parse(await js("JSON.stringify([...document.querySelectorAll('.confirm-root button')].filter(b => b.matches('[data-close],[data-ok]') && b.textContent.trim()).map(b => b.textContent.trim()))")).slice(-2), ['Cancel', 'Remove']);
  await shot('1280-EN-移除確認');
  await click('.confirm-root [data-close]');
  console.log('workflow-editor-dialog-ui-test：全部通過');
} finally { await kit.stop(); }
