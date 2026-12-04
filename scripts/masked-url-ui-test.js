// 連線網址存了不顯示：管理者的抽屜與編輯視窗看得到遮罩後的網址和說明，回應沒有金鑰；
// 一般成員拿不到 urlHint；沒勾任何事件時提示「現在不會送」並附流程設定連結。
// 需要 Chrome 或 Edge 的只有畫面那段；找不到就略過畫面。用法：node scripts/masked-url-ui-test.js
import './test-home.mjs';
import assert from 'node:assert/strict';
import { startKit, until, findBrowser } from './browser-kit.js';

const KEY = 'abcSECRETkey_0123456789';
const MASKED = 'discord.com/api/webhooks/1234…/••••';
const kit = await startKit('maskedurl');
try {
  const { call } = kit;
  const ok = r => { assert.ok(r.status < 300, r.status + JSON.stringify(r.body)); return r.body; };
  const o = ok(await call(null, '/api/join', 'POST', { name: '王小明', role: 'PO' }));
  const h = ok(await call(null, '/api/join', 'POST', { name: '林小美', role: 'PG' }));
  const pj = ok(await call(o.token, '/api/me')).projects[0], P = encodeURIComponent(pj), EXT = `/api/projects/${P}/flow-ext`;
  ok(await call(o.token, `/api/participants/${h.participant.participantId}/projects`, 'PUT', { projects: [pj] }));
  // 沒勾事件，建了也不會真的送出去
  ok(await call(o.token, EXT + '/connections', 'POST', { name: '值班通知', url: `https://discord.com/api/webhooks/123456789012345678/${KEY}`, kind: 'notify' }));

  const mine = ok(await call(o.token, EXT));
  assert.equal(mine.connections[0].urlHint, MASKED);
  assert.ok(!JSON.stringify(mine).includes(KEY), '管理者的回應沒有金鑰');
  const seen = ok(await call(h.token, EXT));
  assert.ok(seen.connections.every(c => !c.urlHint), '一般成員沒有 urlHint');
  assert.ok(!JSON.stringify(seen).includes(KEY) && !JSON.stringify(seen).includes('discord.com'), '一般成員看不到網址');

  if (findBrowser()) {
    const { js, login } = await kit.browser(1280, 900);
    const has = sel => js(`!!document.querySelector(${JSON.stringify(sel)})`);
    const text = sel => js(`document.querySelector(${JSON.stringify(sel)})?.innerText || ''`);
    const click = sel => js(`document.querySelector(${JSON.stringify(sel)}).click(); true`);
    await login(o.token, `/p/${P}/settings/automation`);
    await until(() => has('[data-fa-conn]'), 15000, '連線清單');
    await click('[data-fa-conn]');
    await until(() => has('[data-fa-dtab=set]'), 5000, '抽屜');
    await click('[data-fa-dtab=set]');
    const drawer = await text('[data-fa-drawer]');
    assert.ok(drawer.includes(MASKED), drawer);
    assert.match(drawer, /網址含金鑰，存了就不再顯示；留空沿用原本的，要換才貼新的。/);
    assert.match(await text('[data-fa-nowhen]'), /現在不會送/);
    assert.ok(!drawer.includes(KEY));

    await click('[data-fa-edit="2"]');
    await until(() => has('[data-fa-dlg] [data-ff=url]'), 5000, '編輯網址');
    assert.ok((await js("document.querySelector('[data-fa-dlg] [data-ff=url]').placeholder")).includes(MASKED));
    assert.equal(await js("document.querySelector('[data-fa-dlg] [data-ff=url]').value"), '', '網址欄不帶舊值');
    assert.match(await text('[data-fa-dlg]'), /網址含金鑰，存了就不再顯示/);
    await click('[data-fa-dfoot] [data-close]');
    await until(async () => !(await has('[data-fa-dlg]')), 5000, '關掉編輯');

    await click('[data-fa-nowhen] a[data-settings-section=workflow]');
    await until(() => js("location.pathname.endsWith('/settings/workflow')"), 8000, '到流程設定');
  }
  console.log('masked-url-ui-test：全部通過');
} finally { await kit.stop(); }
