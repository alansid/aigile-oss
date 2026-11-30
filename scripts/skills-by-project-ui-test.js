// 技能依專案分（真的瀏覽器）：
// 1. 技能同步清單按專案分段；從平台進來只列平台（不出現投信的 AI、技能），「看全部專案」後分段、各段「同步這個專案」、全部同步寫明幾個專案幾隻
// 2. 技能頁預設篩到所在的專案，「全部」要自己選
// 3. 同一隻 AI 在兩個以上專案時，我的 AI › 技能、技能頁都有一行提醒
// 4. 同步工具回報共用區有別的專案的技能 → 同步清單、我的 AI › 技能顯示提醒
// 複審補：「同步這個專案」叫醒指令帶 --project（只同步那個專案的技能）；每段右邊的狀態只看這一段（不寫已裝好卻列有新版）；
//         從專案進來，我的 AI 頂部那條寫「同步這個專案」；我的 AI › 技能按專案分組（名稱交錯也分得開）
// 修正前：同步清單把主人所有專案的 AI 擠在一起、每列沒寫專案；技能頁預設「全部」
// 用法：node scripts/skills-by-project-ui-test.js（找不到 Chrome／Edge 就略過）
import assert from 'node:assert';
import { startKit, findBrowser, until } from './browser-kit.js';

if (!findBrowser()) { console.log('skills-by-project-ui-test：略過（找不到 Chrome／Edge）'); process.exit(0); }
const kit = await startKit('skills-by-project');
try {
  const liu = (await kit.call(null, '/api/join', 'POST', { name: '林小安', role: 'PO' })).body; // 管理員
  const SITC = (await kit.call(liu.token, '/api/projects', 'POST', { name: '投信', code: 'sitc' })).body.id;
  assert.ok(SITC, '開投信專案');
  const mkAi = async (name, projects) => (await kit.call(liu.token, '/api/my-ais', 'POST', { projects, roleKey: 'PG', role: 'PG', name, duties: 'x', style: 'x', autonomy: 'x', mustConfirm: 'x', handoff: 'x' })).body.participantId;
  const platPg = await mkAi('平台PG', ['預設專案']), sitcPg = await mkAi('投信PG', [SITC]), both = await mkAi('兩邊PG', ['預設專案', SITC]);
  const skill = n => [{ path: 'SKILL.md', text: `---\nname: ${n}\ndescription: ${n} 的說明\n---\n規則\n` }];
  const up = async (pj, n, body = {}) => { const r = (await kit.call(liu.token, `/api/projects/${encodeURIComponent(pj)}/skills`, 'POST', { files: skill(n), ...body })).body; assert.ok(r.skillId, JSON.stringify(r)); return r.skillId; };
  await up('預設專案', 'plat-rules');
  await up('預設專案', 'zz-plat'); // 名稱跟投信的交錯：照名稱排是 plat-rules、sitc-all、sitc-pg、zz-plat
  await up(SITC, 'sitc-all');
  await up(SITC, 'sitc-pg', { roles: ['PG'] });

  // API：同步清單帶 AI 所屬專案、要移除的帶專案；技能頁帶 AI 在幾個專案（只給數字）
  const syncOf = async () => (await kit.call(liu.token, '/api/skill-sync')).body.items;
  let sync = await syncOf();
  const by = id => sync.find(a => a.aiId === id);
  assert.deepEqual(by(both).projects.sort(), ['預設專案', SITC].sort(), '兩邊PG 的所屬專案');
  assert.deepEqual(by(platPg).skills.map(s => s.name), ['plat-rules', 'zz-plat'], '平台PG 只有平台技能');
  assert.ok(Array.isArray(by(platPg).removedItems), 'removedItems');
  const sk = (await kit.call(liu.token, '/api/skills')).body;
  const aiIn = (pj, id) => sk.projects.find(p => p.id === pj).ais.find(a => a.participantId === id);
  assert.deepEqual([aiIn('預設專案', both).projectCount, aiIn('預設專案', platPg).projectCount], [2, 1], '技能頁：AI 在幾個專案');

  // 同步工具回報共用區有別的專案的技能：名稱不合規則的丟掉；成功的提醒存在這次同步
  const tok = kit.aiToken(platPg);
  const mine = (await kit.call(tok, '/api/me/skills')).body.items.map(s => s.skillId);
  let r = await kit.call(tok, '/api/me/skills/installed', 'POST', { skillIds: mine, sharedOthers: ['sitc-all', 'Bad Name', 5, '../x'] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  sync = await syncOf();
  assert.equal(by(platPg).sync.warn, '同資料夾有別的專案的技能（sitc-all），別的 AI 也會讀到，建議分開資料夾', '共用區提醒');
  assert.equal(by(platPg).sync.lastLine, '', '成功時 lastLine 照舊是空的');
  const tok2 = kit.aiToken(both);
  const mine2 = (await kit.call(tok2, '/api/me/skills')).body.items.map(s => s.skillId);
  await kit.call(tok2, '/api/me/skills/installed', 'POST', { skillIds: mine2.slice(0, 1) }); // 舊工具不帶 sharedOthers：沒有提醒
  sync = await syncOf();
  assert.equal(by(both).sync.warn, '', '沒帶 sharedOthers 就沒有提醒');

  const { js, login, cdp } = await kit.browser(1280, 900);
  const text = sel => js(`(document.querySelector(${JSON.stringify(sel)})?.innerText || '').replace(/\\s+/g, ' ').trim()`);
  const click = sel => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.click(); return true; })()`);
  const secs = () => js("JSON.stringify([...document.querySelectorAll('.modal .sy-pj')].map(s => s.dataset.syPj))").then(JSON.parse);
  const overflow = () => js("(() => { const m = document.querySelector('.modal'); return m ? m.scrollWidth - m.clientWidth : 0; })()");

  for (const w of [1280, 375]) {
    const L = w + 'px ';
    await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: w < 600 });
    // 1. 從平台進來：只列平台那一段，不出現投信的 AI 和技能
    await login(liu.token, '/p/main/my-ai?sync=1');
    await until(() => js("!!document.querySelector('.modal .sy-pj')"), 15000, L + '同步清單');
    assert.deepEqual(await secs(), ['預設專案'], L + '從平台進來只有平台這一段');
    const box = await text('.modal');
    assert.ok(!/投信PG|sitc-/.test(box), L + '從平台進來的同步清單不出現投信：' + box);
    assert.match(await text(`.modal .sy-row[data-sy="${both}"]`), /plat-rules/, L + '兩邊PG 在平台這段只列平台技能');
    assert.match(await text('.modal [data-sy-all]'), /^同步這個專案（2 隻）$/, L + '按鈕寫「同步這個專案」');
    assert.match(await text(`.modal .sy-row[data-sy="${platPg}"] [data-sy-warn]`), /同資料夾有別的專案的技能（sitc-all）/, L + '同步清單顯示共用區提醒');
    assert.ok(await overflow() <= 1, L + '不橫向捲動');
    await until(() => js("!!document.querySelector('#ma-sync [data-sy-banner]')"), 8000, L + '我的 AI 頂部的同步條');
    assert.equal(await text('#ma-sync [data-sy-banner]'), '同步這個專案', L + '從平台進來，頂部那條也寫「同步這個專案」');
    // 看全部專案：分段、各段自己的按鈕、全部同步寫明幾個專案幾隻
    await click('.modal [data-sy-unscope]');
    await until(async () => (await secs()).length === 2, 5000, L + '看全部專案');
    assert.deepEqual(await secs(), ['預設專案', SITC], L + '依專案分段');
    assert.match(await text(`.modal .sy-pj[data-sy-pj="${SITC}"] .sy-pj-h`), /^投信 2 隻 AI 同步這個專案（2 隻）$/, L + '投信那段的標題和按鈕');
    assert.equal(await js(`document.querySelector('.modal .sy-pj[data-sy-pj="${SITC}"] .sy-row[data-sy="${both}"]')?.innerText.includes('plat-rules')`), false, L + '兩邊PG 在投信那段不列平台技能');
    assert.match(await text('.modal [data-sy-all]'), /^全部同步（2 個專案、3 隻 AI）$/, L + '全部同步寫明幾個專案幾隻');
    // 兩邊PG 上次同步成功（只裝了 plat-rules），投信那段的技能都還沒裝：這段右邊寫有新版，不寫已裝好
    assert.equal(await text(`.modal .sy-pj[data-sy-pj="${SITC}"] .sy-row[data-sy="${both}"] .sy-st`), '● 有新版', L + '每段的狀態只看這一段');
    assert.ok(await overflow() <= 1, L + '分段後不橫向捲動');
    if (w === 375) { // 最後一輪才真的叫醒，前面的數字不受影響
      // 同步投信這段：只叫醒投信的兩隻，平台PG 不動
      await click(`.modal [data-sy-pjgo="${SITC}"]`);
      await until(async () => { const s = await syncOf(); return s.find(a => a.aiId === sitcPg).sync.requestedAt && s.find(a => a.aiId === both).sync.requestedAt; }, 8000, L + '叫醒投信兩隻');
      assert.equal((await syncOf()).find(a => a.aiId === platPg).sync.requestedAt, null, L + '平台PG 沒被叫醒');
      // 叫醒指令帶 --project：AI 只同步投信的技能，平台的不動
      const dm = kit.get("SELECT text FROM dms WHERE ai_id = ? AND text LIKE '[技能同步]%' ORDER BY created_at DESC LIMIT 1", both).text;
      assert.ok(dm.includes(`--skills-only --project "${SITC}"`), L + '叫醒指令只同步投信：' + dm);
      // 範圍記在伺服器：重開清單（從平台進來）兩邊PG 在平台那段不顯示投信那次的進度，改寫正在同步投信；狀態照平台這段的技能
      assert.equal((await syncOf()).find(x => x.aiId === both).sync.scope, SITC, 'API 帶這次同步的範圍');
      await kit.call(kit.aiToken(both), '/api/me/skills/sync-status', 'POST', { state: 'running', project: SITC }); // 兩邊PG 開始同步投信
      await js("document.querySelector('.modal-close, [data-close]')?.click()");
      await login(liu.token, '/p/main/my-ai?sync=1');
      await until(() => js(`!!document.querySelector('.modal .sy-row[data-sy="${both}"]')`), 15000, L + '重開同步清單');
      assert.equal(await text(`.modal .sy-row[data-sy="${both}"] [data-sy-busy]`), '正在同步「投信」的技能，好了再同步這一段', L + '重開後還知道在同步哪個專案');
      assert.match(await text('.modal [data-sy-all]'), /^同步這個專案（1 隻）$/, L + '正在同步投信的兩邊PG 不算進預設專案這段的同步');
      // 伺服器也擋：投信還在同步時不能再送預設專案
      const busy = await kit.call(liu.token, '/api/skill-sync', 'POST', { aiIds: [both], project: '預設專案' });
      assert.equal(busy.status, 409, JSON.stringify(busy.body));
      assert.equal(busy.body.error.code, 'SYNC_BUSY');
      assert.match(await text(`.modal .sy-row[data-sy="${both}"] .sy-st`), /^(● 有新版|⚠ 要處理)$/, L + '平台這段照平台的技能顯示，不顯示投信那次的等叫醒／離線');
    }
    await js("document.querySelector('.modal-close, [data-close]')?.click()");

    // 2＋3. 技能頁：從投信進來預設篩投信；兩邊PG 的提醒（只寫數字）
    await login(liu.token, `/p/${encodeURIComponent(SITC)}/my-ai`);
    await until(() => js("!!document.querySelector('#ma-skills')"), 15000, L + '我的 AI');
    await click('#ma-skills');
    await until(() => js("document.querySelectorAll('.sk-card').length > 0"), 15000, L + '技能頁');
    assert.equal(await js("document.querySelector('.sk-chip[aria-pressed=\"true\"]')?.dataset.skf"), SITC, L + '技能頁預設篩到所在的專案（投信）');
    const cards = JSON.parse(await js("JSON.stringify([...document.querySelectorAll('.sk-card .sk-nm')].map(b => b.textContent))"));
    assert.deepEqual(cards.sort(), ['sitc-all', 'sitc-pg'], L + '只列投信的技能');
    assert.match(await text('.sk-multi'), /兩邊PG 在 2 個專案，會拿到每個專案的技能/, L + '技能頁的多專案提醒');
    assert.ok(!/平台PG/.test(await text('.sk-multi')), L + '只在一個專案的不提醒');
    await click('.sk-chip[data-skf=""]');
    await until(() => js("document.querySelectorAll('.sk-card').length === 4"), 5000, L + '自己選「全部」');

    // 3＋4. 我的 AI › 技能：兩邊PG 寫在幾個專案；平台PG 顯示共用區提醒
    await login(liu.token, '/my-ai');
    await until(() => js(`!!document.querySelector('[data-act="row"][data-id="${both}"]')`), 15000, L + '我的 AI 清單');
    await click(`[data-act="row"][data-id="${both}"]`);
    await until(() => js("!!document.querySelector('.sk-multi-ai')"), 10000, L + '兩邊PG 的技能分頁');
    assert.match(await text('.sk-multi-ai'), /這隻 AI 在 2 個專案（預設專案、投信），會拿到每個專案的技能/, L + '我的 AI 的多專案提醒');
    // 按專案分組：每組一個標題，組內照名稱；名稱交錯（sitc-* 夾在 plat-rules、zz-plat 中間）也分得開
    await until(() => js(`document.querySelectorAll('[data-ma-skills="${both}"] .sk-ai-pj').length === 2`), 10000, L + '我的 AI › 技能按專案分組');
    const groups = JSON.parse(await js(`JSON.stringify([...document.querySelectorAll('[data-ma-skills="${both}"] .sk-ai-pj')].map(h => { const out = [h.dataset.skAipj]; for (let n = h.nextElementSibling; n && !n.matches('.sk-ai-pj'); n = n.nextElementSibling) if (n.matches('.sk-row')) out.push(n.querySelector('.sk-main b').textContent); return out; }))`));
    assert.deepEqual(groups, [['預設專案', 'plat-rules', 'zz-plat'], [SITC, 'sitc-all', 'sitc-pg']], L + '分組與組內順序');
    assert.match(await text(`[data-ma-skills="${both}"] .sk-ai-pj[data-sk-aipj="${SITC}"]`), /^投信 2 個技能$/, L + '組標題寫專案名稱');
    await click(`[data-act="row"][data-id="${platPg}"]`);
    await until(() => js(`!!document.querySelector('[data-ma-skills="${platPg}"] [data-sk-warn]')`), 10000, L + '平台PG 的技能分頁');
    assert.match(await text(`[data-ma-skills="${platPg}"] [data-sk-warn]`), /同資料夾有別的專案的技能（sitc-all）/, L + '我的 AI 顯示共用區提醒');
    assert.equal(await js(`!!document.querySelector('[data-ma-skills="${platPg}"] .sk-multi-ai')`), false, L + '只在一個專案的 AI 不提醒');
    assert.equal(await js(`document.querySelectorAll('[data-ma-skills="${platPg}"] .sk-ai-pj').length`), 0, L + '只有一個專案的技能不分組');
  }
  // 英文介面：同步清單、共用區提醒、多專案提醒都是英文
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await login(liu.token, '/');
  await js("localStorage.setItem('aigile-lang', 'en'); true");
  await login(liu.token, '/p/main/my-ai?sync=1');
  await until(() => js("document.documentElement.lang === 'en' && !!document.querySelector('.modal [data-sy-unscope]')"), 15000, 'EN 同步清單');
  assert.equal(await text('.modal [data-sy-unscope]'), 'Show all projects ›', 'EN 看全部專案');
  assert.match(await text(`.modal .sy-row[data-sy="${platPg}"] [data-sy-warn]`), /This folder has skills from another project \(sitc-all\); other AIs here will load them too/, 'EN 共用區提醒');
  await js("document.querySelector('.modal-close, [data-close]')?.click()");
  await login(liu.token, '/my-ai');
  await until(() => js(`!!document.querySelector('[data-act="row"][data-id="${both}"]')`), 15000, 'EN 我的 AI');
  await click(`[data-act="row"][data-id="${both}"]`);
  await until(() => js("!!document.querySelector('.sk-multi-ai')"), 10000, 'EN 兩邊PG 的技能分頁');
  assert.match(await text('.sk-multi-ai'), /This AI is in 2 projects \(.+\) and gets the skills of each one/, 'EN 多專案提醒');
  await until(() => js(`!!document.querySelector('[data-ma-skills="${both}"] .sk-ai-pj[data-sk-aipj="${SITC}"] span')`), 10000, 'EN 技能分組');
  assert.equal(await text(`[data-ma-skills="${both}"] .sk-ai-pj[data-sk-aipj="${SITC}"] span`), '2 skills', 'EN 分組標題的技能數');
  console.log('skills-by-project-ui-test：全部通過');
} finally { await kit.stop(); }
