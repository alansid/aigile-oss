// 我的 AI 展開區
// A. 本機 AI 分頁固定「接入、技能、設定」，從哪裡打開都一樣；雲端只有「雲端、設定」、停用的只有「設定」
// B. 還沒接上：打開看接入；右上兩顆並排，都打開接入並停在對應那張卡；工具預設這隻 AI 記錄的；Copilot／其他只有「手動接入」、只有一張卡
// C. 已接好：打開看技能；接入先寫現況（工具、電腦、資料夾、開多久），別的接法與之後要再接上收起；「⋯ › 手動接入」會展開並停在那張卡
// D. 技能：同步在最上面，說明一行可關，狀態靠右
// E. 1280／375 不橫向捲動；手機分頁三等分
// 滑鼠真的點。用法：node scripts/ai-panel-ui-test.js（截圖：SHOTS_DIR=資料夾）
import './test-home.mjs';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { startKit, findBrowser, until, sleep } from './browser-kit.js';

if (!findBrowser()) { console.log('ai-panel-ui-test：略過（找不到 Chrome／Edge）'); process.exit(0); }
const kit = await startKit('p539');
try {
  const { call, sql } = kit;
  const ok = async (token, route, method, body) => { const r = await call(token, route, method, body); assert.ok(r.status < 300, route + '：' + r.status + ' ' + (r.body?.error?.message || '')); return r.body; };
  const owner = await ok(null, '/api/join', 'POST', { name: 'Owner', role: 'PO' });
  const mk = async name => ok(owner.token, '/api/my-ais', 'POST', { projects: ['預設專案'], roleKey: 'PG', role: '程式開發', name, duties: 't', style: 't', autonomy: 't', mustConfirm: 't', handoff: 't' });
  const fresh = await mk('codex-開發-新'), none = await mk('還沒選工具'), runner = await mk('codex-開發-商店'), manual = await mk('claude-自己貼'), cop = await mk('copilot-助手'), oth = await mk('opencode-助手'), off = await mk('停用的助手'), cloud = await mk('雲端助手');
  const seen = id => sql("UPDATE participants SET last_seen_at = ? WHERE id = ?", Date.now(), id);
  // 記錄的工具：fresh 上次接入檢查回報 codex；runner 啟動器登記 codex；manual claude
  const tool = (id, t) => sql('INSERT INTO skill_syncs (ai_id, tool) VALUES (?,?) ON CONFLICT (ai_id) DO UPDATE SET tool = excluded.tool', id, t);
  tool(fresh.participantId, 'codex'); tool(manual.participantId, 'claude'); tool(cop.participantId, 'copilot'); tool(oth.participantId, 'other');
  seen(runner.participantId); seen(manual.participantId); seen(cop.participantId);
  await ok(owner.token, `/api/my-ais/${off.participantId}/disable`, 'POST');
  const { otp } = await ok(owner.token, '/api/launcher/otp', 'POST');
  const pc = await ok(null, '/api/launcher/pair', 'POST', { otp, name: '小明的筆電', platform: 'win32', workspace: 'D:/shop' });
  const since = Date.now() - 2 * 3600_000 - 60_000;
  sql('INSERT INTO launcher_regs (launcher_id, ai_id, agent, folder, tool, updated_at) VALUES (?,?,?,?,?,?)', pc.launcherId, runner.participantId, 'PG_X', 'D:/shop', 'codex', since);
  sql("INSERT INTO launcher_jobs (id, owner_id, ai_id, launcher_id, agent, folder, tool, status, created_at, updated_at, setup_claimed_at, stop_hash) VALUES ('ljob_a',(SELECT owner_id FROM participants WHERE id = ?),?,?,'PG_X','D:/shop','codex','opened',?,?,?,'x')", runner.participantId, runner.participantId, pc.launcherId, since, since, since);
  const online = () => ok(pc.token, '/api/launcher/poll');

  const sk0 = { project: '預設專案', scripts: 0, hasScripts: false, allowed: true, install: true, to: 'roles', roles: ['PG'], why: '', sha256: 'ab'.repeat(32) };
  const skills = [{ ...sk0, skillId: 'skl_a', name: 'shop-rules', version: 3, state: 'latest', description: '寫程式、修 bug、交付卡片時用：只改任務要求的。' },
    { ...sk0, skillId: 'skl_b', name: 'release-notes', version: 3, state: 'new', installedVersion: 2, description: '整理上線說明的格式與用字' },
    { ...sk0, skillId: 'skl_c', name: 'db-helper', version: 1, state: 'new', installedVersion: null, hasScripts: true, scripts: 2, allowed: false, install: false, description: '資料庫小工具' }];
  const { js, login, cdp } = await kit.browser(1280, 900);
  await cdp('Page.enable');
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { const f = window.fetch; window.fetch = async (u, o) => { const r = await f(u, o); if (String(u).includes('/api/my-ais/${runner.participantId}/skills')) return new Response(JSON.stringify({ items: ${JSON.stringify(skills)}, removed: [], sync: null }), { status: 200, headers: { 'content-type': 'application/json' } }); if (!String(u).includes('/api/my-ais') || String(u).includes('/api/my-ais/') || (o && o.method && o.method !== 'GET')) return r; const d = await r.json(); const x = (d.items || []).find(i => i.participantId === '${cloud.participantId}'); if (x) x.cloud = { kindLabel: 'Claude', model: 'claude-sonnet-5-5', maxTools: 20, maxTokens: 100000, today: { runs: 0, tokens: 0 }, runs: [] }; return new Response(JSON.stringify(d), { status: r.status, headers: { 'content-type': 'application/json' } }); }; })();` });
  const J = async code => JSON.parse(await js(`JSON.stringify(${code})`));
  const size = (w, h) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 });
  const shots = process.env.SHOTS_DIR;
  const shot = async name => { if (!shots) return; fs.mkdirSync(shots, { recursive: true }); await sleep(300); fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); };
  const click = async (expr, label) => {
    await until(() => js(`!!(${expr})`), 8000, label);
    const p = await J(`(() => { const x = ${expr}; x.scrollIntoView({ block: 'center' }); const r = x.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
    await sleep(200);
  };
  const q = (id, sel) => `document.querySelector('[data-ma="${id}"] ${sel}')`;
  const tabs = id => J(`[...document.querySelectorAll('[data-ma="${id}"] .ma-tabs [data-tab]')].map(b => [b.dataset.tab, b.getAttribute('aria-selected') === 'true'])`);
  const names = async id => (await tabs(id)).map(t => t[0]).join(',');
  const cur = async id => (await tabs(id)).find(t => t[1])?.[0];
  const mainBtns = id => J(`[...document.querySelectorAll('[data-ma="${id}"] .ma-row .ma-right > .btn:not(.ma-more)')].map(b => b.textContent.trim())`);
  const hscroll = () => js('document.documentElement.scrollWidth > innerWidth + 1');
  const openRow = async id => { await click(q(id, '.ma-row .ma-nm b'), '展開'); await until(() => js(`!!${q(id, '.ma-tabs')}`), 5000, '分頁'); };
  const closeRow = async id => { if (await js(`!!${q(id, '.ma-panel')}`)) await js(`(${q(id, '.ma-ptop [data-act="row"]')}).click(); true`); };
  const inView = async (sel, label) => { const r = await J(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return [r.top, r.bottom, innerHeight]; })()`); assert.ok(r[0] < r[2] && r[1] > 0, label + JSON.stringify(r)); };

  for (const [w, h] of [[1280, 900], [375, 800]]) {
    await size(w, h); await online();
    await login(owner.token, '/my-ai');
    await until(() => js(`!!${q(fresh.participantId, '.ma-row')}`), 10000, '我的 AI');
    // B 還沒接上：每列一顆接入按鈕。
    assert.deepEqual(await mainBtns(fresh.participantId), ['接上…'], `B ${w} 右上只有接上`);
    assert.match(await js(`${q(fresh.participantId, '.ma-st')}.textContent`), /還沒接上/);
    assert.ok(!(await hscroll()), `E ${w} 列表不橫向捲動`);
    await shot(`${w}-列表`);
    await openRow(fresh.participantId);
    assert.equal(await names(fresh.participantId), 'conn,skills,set', `A ${w} 固定三個`);
    assert.equal(await cur(fresh.participantId), 'conn', `B ${w} 打開看接入`);
    assert.equal(await js(`${q(fresh.participantId, '.ma-tool [aria-pressed="true"]')}?.dataset.tool`), 'codex', `B ${w} 工具預設這隻 AI 記錄的`);
    const ways = await J(`[...document.querySelectorAll('[data-ma="${fresh.participantId}"] .ma-way')].map(x => { const r = x.getBoundingClientRect(); return [x.dataset.way, Math.round(r.top), Math.round(r.width)]; })`);
    assert.deepEqual(ways.map(x => x[0]), ['run', 'line'], `B ${w} 兩種接法`);
    if (w === 1280) assert.equal(ways[0][1], ways[1][1], 'B 並排'); else assert.ok(ways[1][1] > ways[0][1], 'B 上下排');
    if (w === 375) { const ws = await J(`[...document.querySelectorAll('[data-ma="${fresh.participantId}"] .ma-tabs button')].map(b => Math.round(b.getBoundingClientRect().width))`); assert.ok(Math.max(...ws) - Math.min(...ws) <= 2, 'E 三等分 ' + ws); }
    assert.ok(!(await hscroll()), `E ${w} 還沒接上不橫向捲動`);
    await shot(`${w}-接入-還沒接上`);
    for (const t of ['skills', 'set', 'conn']) { await click(q(fresh.participantId, `.ma-tabs [data-tab="${t}"]`), t); assert.equal(await names(fresh.participantId), 'conn,skills,set', `A ${w} 切到 ${t} 還是三個`); }
    // 在電腦上跑（卡上）開視窗，工具預設 codex
    await click(q(fresh.participantId, '.ma-way[data-way="run"] .btn'), '在電腦上跑卡');
    await until(() => js(`!!document.querySelector('.ma-launch-dialog[open]')`), 5000, '視窗');
    assert.equal(await js(`document.querySelector('.ma-launch-dialog [name=tool]').value`), 'codex', `B ${w} 視窗工具預設`);
    await js(`document.querySelector('.ma-launch-dialog').close(); true`);
    await closeRow(fresh.participantId);
    // 主按鈕開推薦接法，選單開手動接法。
    await click(q(fresh.participantId, '.ma-row [data-way="run"]'), '右上在電腦上跑');
    assert.equal(await cur(fresh.participantId), 'conn'); await inView(`[data-ma="${fresh.participantId}"] .ma-way[data-way="run"]`, `B ${w} 停在在電腦上跑`);
    assert.equal(await js(`document.activeElement.closest('.ma-way')?.dataset.way`), 'run', `B ${w} 焦點在那張卡`);
    await closeRow(fresh.participantId);
    await click(q(fresh.participantId, '.ma-more'), '⋯');
    await click(q(fresh.participantId, '.ma-menu [data-way="line"]'), '手動接入');
    await inView(`[data-ma="${fresh.participantId}"] .ma-way[data-way="line"]`, `B ${w} 停在自己貼一行`);
    assert.equal(await js(`document.activeElement.closest('.ma-way')?.dataset.way`), 'line', `B ${w} 焦點在那張卡`);
    await closeRow(fresh.participantId);
    // 沒記錄工具：只秀第 1 步
    await openRow(none.participantId);
    assert.ok(!(await js(`!!${q(none.participantId, '.ma-way')}`)) && /選好工具/.test(await js(`${q(none.participantId, '.ma-panel')}.textContent`)), `B ${w} 沒選工具只秀第 1 步`);
    await shot(`${w}-接入-沒選工具`);
    await closeRow(none.participantId);
    // Copilot、其他：只有手動接入、只有一張卡
    for (const [x, label] of [[oth, '其他'], [cop, 'Copilot']]) {
      assert.deepEqual(await mainBtns(x.participantId), [x === cop ? '怎麼停？' : '接上…'], `B ${w} ${label} 每列只有一顆`);
      await click(q(x.participantId, '.ma-more'), '⋯');
      await click(q(x.participantId, '.ma-menu [data-way="line"]'), label);
      assert.equal(await cur(x.participantId), 'conn');
      assert.deepEqual(await J(`[...document.querySelectorAll('[data-ma="${x.participantId}"] .ma-way')].map(e => e.dataset.way)`), ['line'], `B ${w} ${label} 只有一張卡`);
      assert.ok(!(await js(`!!${q(x.participantId, '[data-act="local-launch"], [data-act="local-change"]')}`)), `B ${w} ${label} 沒有在電腦上跑`);
      assert.ok(!(await hscroll()), `E ${w} ${label}`);
      await shot(`${w}-接入-${label}`);
      await closeRow(x.participantId);
    }
    assert.match(await js(`${q(cop.participantId, '.ma-row')}.textContent`), /在線|閒置|待命/);
    // C 已接好：打開看技能，接入先寫現況
    assert.deepEqual(await mainBtns(runner.participantId), ['停止'], `C ${w} 只剩一顆`);
    await openRow(runner.participantId);
    assert.equal(await cur(runner.participantId), 'skills', `C ${w} 打開看技能`);
    assert.equal(await names(runner.participantId), 'conn,skills,set', `A ${w} 已接好也是三個`);
    await until(() => js(`!!${q(runner.participantId, '[data-sk-sync]')}`), 8000, '技能');
    await shot(`${w}-技能`);
    const sk = await J(`(() => { const b = document.querySelector('[data-ma="${runner.participantId}"] [data-sk-sync]').getBoundingClientRect(), first = document.querySelector('[data-ma="${runner.participantId}"] .sk-row, [data-ma="${runner.participantId}"] .ma-skills > p.muted'); return { top: b.top, row: first ? first.getBoundingClientRect().top : 9999, sum: document.querySelector('[data-ma="${runner.participantId}"] .ma-sk-sum').textContent }; })()`);
    assert.deepEqual(await J(`[...document.querySelectorAll('[data-ma="${runner.participantId}"] .sk-side > .pill-tag')].map(x => x.textContent)`), ['等你允許', '有新版', '最新'], `D ${w} 狀態`);
    assert.match(sk.sum, /技能 3 個1 個有新版1 個等你允許/); assert.ok((await js(`${q(runner.participantId, '.ma-skills')}.textContent`)).includes('第 2 版 → 第 3 版'));
    assert.ok(sk.top < sk.row && /技能 \d+ 個/.test(sk.sum), `D ${w} 同步在最上面 ${JSON.stringify(sk)}`);
    if (await js(`!!${q(runner.participantId, '.sk-intro')}`)) { assert.ok(await js(`${q(runner.participantId, '.sk-intro')}.classList.contains('one')`), 'D 說明一行'); }
    await click(q(runner.participantId, '.ma-tabs [data-tab="conn"]'), '接入');
    const now = await js(`${q(runner.participantId, '.ma-now')}.textContent`);
    for (const k of ['用 Codex', '「小明的筆電」D:/shop', '平台幫你開的', '開了 2 小時', '換電腦或資料夾…']) assert.ok(now.includes(k), `C ${w} 現況 ${k}：${now}`);
    assert.deepEqual(await J(`[...document.querySelectorAll('[data-ma="${runner.participantId}"] .ma-panel > details')].map(d => d.open)`), [false, false, false], `C ${w} 別的接法、之後要再接上、進階都收起`);
    assert.ok(!(await hscroll()), `E ${w} 已接好不橫向捲動`);
    await shot(`${w}-接入-已接好`);
    await closeRow(runner.participantId);
    // ⋯ › 手動接入：展開別的接法並停在那張卡
    await click(q(runner.participantId, '.ma-more'), '⋯');
    await click(`[...document.querySelectorAll('.ma-menu [role=menuitem]')].find(b => b.textContent.includes('手動接入'))`, '手動接入');
    assert.ok(await js(`${q(runner.participantId, '.ma-way[data-way="line"]')}.getClientRects().length > 0`), `C ${w} 手動接入展開`);
    await inView(`[data-ma="${runner.participantId}"] .ma-way[data-way="line"]`, `C ${w} 停在自己貼一行`);
    await shot(`${w}-接入-已接好-手動接入`);
    await closeRow(runner.participantId);
    // 自己貼一行接上的：寫清楚不是平台開的
    await click(q(manual.participantId, '.ma-row .ma-nm b'), '自己貼'); await click(q(manual.participantId, '.ma-tabs [data-tab="conn"]'), '接入');
    const m = await js(`${q(manual.participantId, '.ma-now')}.textContent`);
    assert.ok(m.includes('用 Claude Code') && m.includes('你自己接上的') && !m.includes('在電腦上跑…'), `C ${w} 自己貼：${m}`);
    assert.deepEqual(await mainBtns(manual.participantId), ['怎麼停？'], `C ${w} 自己接上、已在線：只提供停止說明`);
    await shot(`${w}-接入-自己接上的`);
    await closeRow(manual.participantId);
    // A 停用、雲端
    await openRow(off.participantId);
    assert.equal(await names(off.participantId), 'set', `A ${w} 停用只有設定`);
    assert.deepEqual(await mainBtns(off.participantId), ['重新啟用']);
    await shot(`${w}-停用的`);
    await closeRow(off.participantId);
    // 雲端（列表回應補上雲端欄位，不用真的接模型）
    await until(() => js(`!!${q(cloud.participantId, '.ma-cloud')}`), 8000, '雲端 AI');
    await openRow(cloud.participantId);
    assert.equal(await names(cloud.participantId), 'cloud,set', `A ${w} 雲端`);
    await shot(`${w}-雲端`);
    await closeRow(cloud.participantId);
  }
  console.log('ai-panel-ui-test：全部通過');
} catch (e) {
  console.error('ai-panel-ui-test 失敗：', e.message, (e.stack || '').replace(/[^]*?(?=at )/, '').slice(0, 300));
  process.exitCode = 1;
} finally {
  await kit.stop();
}
