// 畫面測試：PLAT-751 React 專案設定（左側選單、程式庫與分支雙行、流程頁步驟表＋審查共用設定預留區）
// 用法：node scripts/settings-redesign-ui-test.js（設 SETTINGS_SHOTS=資料夾 可存截圖）
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
process.env.AIGILE_WEB_DIR = 'dist';
const { startKit, findBrowser, until, sleep } = await import('./browser-kit.js');

if (!findBrowser()) {
  console.log('settings-redesign-ui-test：略過（找不到 Chrome／Edge）');
  process.exit(0);
}

const kit = await startKit('set751');
try {
  const { call } = kit;
  const admin = await kit.deviceJoin('劉昱志', 'set751-owner', { role: 'PO' });
  // 設定 2 個程式庫（含讀取金鑰），確認雙行排版＋清除金鑰不換行
  const repoPut = await call(admin.token, '/api/projects/%E9%A0%90%E8%A8%AD%E5%B0%88%E6%A1%88/repo', 'PUT', {
    items: [
      { name: 'main', url: 'https://github.com/yizhi-labs/aigile-platform', branch: 'main', primary: true, readKey: 'secret-1' },
      { name: 'tools', url: 'https://github.com/yizhi-labs/aigile-platform-internal-tools-monorepo', branch: 'release', primary: false, readKey: 'secret-2' },
    ],
  });
  assert.equal(repoPut.status, 200);
  // 設定 2 套流程（預設展開步驟表＋次要收成步驟串）
  const wfGet = await call(admin.token, '/api/projects/%E9%A0%90%E8%A8%AD%E5%B0%88%E6%A1%88/workflow');
  const baseStep = { version: 2, completion: 'manual', skipWhen: 'never', approval: { required: false, count: 1, allowAuthor: true, eligibleIds: [] } };
  const wfPut = await call(admin.token, '/api/projects/%E9%A0%90%E8%A8%AD%E5%B0%88%E6%A1%88/workflow', 'PUT', {
    mode: 'configured',
    confirmProjectName: '預設專案',
    baseRevision: wfGet.body.revision,
    repositories: [],
    flows: [
      {
        id: 'dev',
        name: '開發流程',
        isDefault: true,
        cardTypes: [],
        emergency: false,
        steps: [
          { ...baseStep, id: 's1', name: 'PO確認', action: 'custom', scope: 'card', dependsOn: [], assignee: { kind: 'person', id: admin.participant.participantId } },
          { ...baseStep, id: 's2', name: '開發', action: 'custom', scope: 'card', dependsOn: ['s1'], assignee: { kind: 'person', id: admin.participant.participantId }, completion: 'written', completionText: '改前改後截圖' },
          { ...baseStep, id: 's3', name: '提交', action: 'commit', scope: 'card', dependsOn: ['s2'], assignee: { kind: 'person', id: admin.participant.participantId } },
        ],
      },
      {
        id: 'hotfix',
        name: '小修正',
        isDefault: false,
        cardTypes: [],
        emergency: false,
        steps: [
          { ...baseStep, id: 'h1', name: '確認', action: 'custom', scope: 'card', dependsOn: [], assignee: { kind: 'person', id: admin.participant.participantId } },
          { ...baseStep, id: 'h2', name: '修改', action: 'develop', scope: 'card', dependsOn: ['h1'], assignee: { kind: 'person', id: admin.participant.participantId } },
        ],
      },
    ],
  });
  assert.equal(wfPut.status, 200, `wfPut: ${JSON.stringify(wfPut.body)}`);

  const { js, login, cdp } = await kit.browser(1280, 900);
  const shotDir = process.env.SETTINGS_SHOTS || '';
  const shot = async name => {
    if (!shotDir) return;
    fs.mkdirSync(shotDir, { recursive: true });
    fs.writeFileSync(
      path.join(shotDir, `${name}.png`),
      Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'),
    );
  };

  // 1. 程式庫與分支＋左側選單（1280 中文淺色）
  await login(admin.token, '/p/%E9%A0%90%E8%A8%AD%E5%B0%88%E6%A1%88/settings/repositories');
  await until(() => js("!!document.querySelector('.repo-card .repo-r1') && !!document.querySelector('[data-settings-section=\"workflow\"]')"), 8000, 'repos page');
  await sleep(300);

  assert.equal(await js("!!document.querySelector('[data-settings-section=\"review\"]')"), false, '左側選單不應再有審查');
  assert.equal(await js("document.querySelectorAll('.settings-nav .settings-chevron').length"), 0, '不應再有每列 › 箭頭');
  assert.equal(await js("document.querySelector('.settings-nav [aria-current=\"page\"]').dataset.settingsSection"), 'repositories');
  assert.equal(await js("document.querySelector('[data-settings-count=\"repositories\"]').textContent"), '2');
  assert.equal(await js("!!document.querySelector('.repo-r2 .repo-keyclear-chk')"), true, '已設定金鑰應顯示清除金鑰');
  assert.equal(
    await js("(() => { const t = document.querySelectorAll('.repo-url-input'); return [...t].every(el => el.scrollWidth <= el.clientWidth + 2 && el.scrollHeight <= el.clientHeight + 2); })()"),
    true,
    '程式庫網址應完整顯示不被水平或垂直截斷',
  );
  assert.equal(await js('document.documentElement.scrollWidth > innerWidth + 1'), false, '程式庫 1280 不應有水平捲軸');
  await shot('1-settings-repos-1280');

  // 2. 流程頁（1280 中文淺色＋英文深色）
  await js("document.querySelector('[data-settings-section=\"workflow\"]').click()");
  await until(() => js("!!document.querySelector('.wf-summary-bar') && !!document.querySelector('[data-wf-review-shared]')"), 8000, 'workflow tab');
  await sleep(300);

  assert.equal(await js("document.querySelector('[data-wf-review-shared]').open"), false, '審查共用設定預設收合');
  assert.equal(await js("document.querySelectorAll('.wf-step-num').length > 0"), true, '應有圓形步驟編號');
  assert.equal(await js('document.documentElement.scrollWidth > innerWidth + 1'), false, '流程頁 1280 不應有水平捲軸');
  await shot('2-settings-workflow-zh-1280');

  // 英文深色（寫入 aigile-switch-theme 讓重載後真正呈現深色主題）
  await js("localStorage.setItem('aigile-lang', 'en'); localStorage.setItem('aigile-switch-theme', 'dark'); location.reload();");
  await until(() => js("document.documentElement.lang === 'en' && document.documentElement.dataset.theme === 'dark' && !!document.querySelector('.wf-summary-bar')"), 8000, 'en dark workflow');
  await sleep(300);
  assert.equal(await js('document.documentElement.scrollWidth > innerWidth + 1'), false, '英文深色 1280 不應有水平捲軸');
  await shot('3-settings-workflow-en-dark-1280');

  // 3. 窄螢幕 < 900px 收成「目前位置 ▾」
  await cdp('Emulation.setDeviceMetricsOverride', { width: 720, height: 900, deviceScaleFactor: 1, mobile: true });
  await sleep(200);
  assert.equal(await js("!!document.querySelector('[data-settings-nav-toggle]')"), true, '窄螢幕應出現目前位置切換鈕');
  assert.equal(await js("getComputedStyle(document.querySelector('.settings-nav')).display"), 'none', '預設應收起選單');
  await js("document.querySelector('[data-settings-nav-toggle]').click()");
  await until(() => js("getComputedStyle(document.querySelector('.settings-nav')).display !== 'none'"), 3000, 'open mobile nav');

  console.log('settings-redesign-ui-test：全部通過');
} finally {
  await kit.stop();
}
