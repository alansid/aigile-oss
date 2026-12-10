// 短版接入依工具出文字（API）：onboarding、onboarding-link 收 tool（claude／codex／copilot／other），不認得的值當沒帶；
// 接入設定第五節只給選的工具（opencode 在「其他」版）。畫面在 web/e2e/my-ai.spec.ts、token-launch.spec.ts。
// 用法：node scripts/onboard-tool-test.js
import assert from 'node:assert';
import { startKit } from './browser-kit.js';

const kit = await startKit('tool');
async function runChecks() {
  const { call } = kit;
  const P = '預設專案';
  const boss = (await call(null, '/api/join', 'POST', { name: '林志明', role: 'PO' })).body;
  const newAi = async name => (await call(boss.token, '/api/my-ais', 'POST', { projects: [P], roleKey: 'PG', role: 'PG', name, duties: 'x', style: 'x', autonomy: 'x', mustConfirm: 'x', handoff: 'x' })).body;
  const A = await newAi('志明的程式開發'), B = await newAi('志明的測試');

  // ---------- 1. API ----------
  const linkText = async tool => {
    const l = await call(boss.token, `/api/my-ais/${A.participantId}/onboarding-link`, 'POST', { autoStandby: true, ...(tool !== undefined ? { tool } : {}) });
    assert.equal(l.status, 200, 'onboarding-link 收 tool：' + tool);
    const r = await fetch(kit.BASE + new URL(l.body.url).pathname);
    assert.equal(r.status, 200);
    return (await r.text()).replace(/[A-Za-z0-9_-]{40,}/g, 'TOKEN').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'TIME'); // 每次讀連結都發新 Token
  };
  const base = await linkText(undefined);
  // 接入設定第五節只給選的工具；沒選＝照 Claude Code 寫並提醒選工具；不認得的值當沒帶
  assert.match(base, /## 五、待命：Claude Code[^\n]*\n- 林志明 沒在網頁選工具/, '沒選工具：照 Claude Code 寫並提醒');
  assert.equal(await linkText('bogus'), base, '一次性連結：tool=bogus 當沒帶');
  const byTool = { claude: '## 五、待命：Claude Code', codex: '## 五、待命：Codex', antigravity: '## 五、待命：Antigravity CLI', copilot: '## 五、待命：手動（Copilot CLI', other: '## 五、待命：其他工具' };
  for (const [t, head] of Object.entries(byTool)) {
    const txt = await linkText(t);
    assert.ok(txt.includes(head) && !txt.includes('沒在網頁選工具'), `一次性連結：tool=${t} 出 ${head}`);
    assert.equal(/aigile-opencode\.mjs/.test(txt), t === 'other', `opencode 的接法只在「其他」版（tool=${t}）`);
  }
  for (const t of ['codex', 'bogus']) assert.equal((await call(boss.token, `/api/my-ais/${A.participantId}/onboarding?tool=${t}`)).status, 200, `完整版 GET 收 tool=${t}`);
  assert.equal((await call(boss.token, `/api/my-ais/${A.participantId}/onboarding`, 'POST', { tool: 'claude' })).status, 200, '完整版 POST 收 tool');
  console.log('onboard-tool-test：API 通過');

}

try {
  await runChecks();
} catch (e) {
  console.error('onboard-tool-test 失敗：', e.stack || e.message); process.exitCode = 1;
} finally { await kit.stop(); }
