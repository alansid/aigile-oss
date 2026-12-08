// 畫面測試：管理後台「技能」頁排版（搜尋＋新增同列、緊湊「更多 ▾」膠囊、收合多專案警告、中英深淺 1280 不跑版）
// 用法：node scripts/skills-layout-ui-test.js（設 SKILLS_SHOTS=資料夾 可存截圖）
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
process.env.AIGILE_WEB_DIR = 'dist';
const { startKit, findBrowser, until, sleep } = await import('./browser-kit.js');

if (!findBrowser()) {
  console.log('skills-layout-ui-test：略過（找不到 Chrome／Edge）');
  process.exit(0);
}

const kit = await startKit('sklay');
try {
  const { call } = kit;
  const admin = await kit.deviceJoin('劉昱志', 'sklay-owner', { role: 'PO' });
  const extraProjects = ['專案甲', '專案乙', '專案丙', '專案丁', '專案戊'];
  const allProjects = ['預設專案', '第二專案'];
  for (const name of extraProjects) {
    const r = await call(admin.token, '/api/projects', 'POST', { name });
    assert.equal(r.status, 201, `create project ${name}: ${JSON.stringify(r.body)}`);
    allProjects.push(r.body.id || r.body.project?.id || name);
  }
  // 兩隻 AI 同時在多個專案，觸發多專案警告
  const ai1Res = await call(admin.token, '/api/my-ais', 'POST', { name: 'PO助手', roleKey: 'PO', role: '產品負責', duties: '協助產品規劃與驗收', style: 't', autonomy: 't', mustConfirm: 't', handoff: 't', projects: allProjects.slice(0, 3) });
  const ai2Res = await call(admin.token, '/api/my-ais', 'POST', { name: 'PG助手', roleKey: 'PG', role: '程式開發', duties: '協助程式開發與測試', style: 't', autonomy: 't', mustConfirm: 't', handoff: 't', projects: allProjects.slice(0, 2) });
  assert.ok(ai1Res.status < 300 && ai2Res.status < 300, `my-ais: ${ai1Res.status} ${JSON.stringify(ai1Res.body)}`);

  const { js, login, cdp } = await kit.browser(1280, 900);
  const shotDir = process.env.SKILLS_SHOTS || '';
  const shot = async name => {
    if (!shotDir) return;
    fs.mkdirSync(shotDir, { recursive: true });
    fs.writeFileSync(
      path.join(shotDir, `${name}.png`),
      Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'),
    );
  };

  await login(admin.token, '/admin/skills');
  await until(() => js("!!document.querySelector('.sk-bar [data-sknew]') && !!document.querySelector('.sk-bar .sk-more')"), 8000, 'skills page');
  await sleep(300);

  // 1. 標題＋說明在左、搜尋框＋新增技能在右同一列
  const topMetrics = await js(`(() => {
    const h = document.querySelector('.sk-head-inline .adm-h').getBoundingClientRect();
    const q = document.querySelector('.sk-bar-top .sk-q').getBoundingClientRect();
    const b = document.querySelector('.sk-bar-top [data-sknew]').getBoundingClientRect();
    return { hTop: h.top, qTop: q.top, bTop: b.top, qRight: q.right, bLeft: b.left };
  })()`);
  assert.ok(Math.abs(topMetrics.hTop - topMetrics.qTop) < 20, '標題與搜尋應在同一列');
  assert.ok(Math.abs(topMetrics.qTop - topMetrics.bTop) < 12, '搜尋與新增技能應在同一列');
  assert.ok(topMetrics.qRight <= topMetrics.bLeft + 2, '搜尋與新增技能不重疊');

  // 2. 「更多 ▾」下拉是緊湊膠囊（不撐滿整行）且與專案膠囊同列
  const chipMetrics = await js(`(() => {
    const c = document.querySelector('.sk-bar-chips .sk-chip').getBoundingClientRect();
    const mEl = document.querySelector('.sk-bar-chips .sk-more');
    const m = mEl.getBoundingClientRect();
    const cs = getComputedStyle(mEl);
    return { cTop: c.top, mTop: m.top, mWidth: m.width, cHeight: c.height, mHeight: m.height, cssW: cs.width, cssFlex: cs.flex, cssDisp: cs.display, cls: mEl.className };
  })()`);
  assert.ok(chipMetrics.mWidth < 220, `更多膠囊不應撐滿整行，實際 ${JSON.stringify(chipMetrics)}`);
  assert.ok(Math.abs(chipMetrics.cTop - chipMetrics.mTop) < 12, '更多膠囊應與專案膠囊同列');

  // 3. 多專案警告收成一行，點開才列名單
  assert.equal(await js("document.querySelector('details.sk-multi').open"), false, '多專案警告預設應收合');
  assert.match(await js("document.querySelector('details.sk-multi summary').textContent"), /2 隻 AI 在多個專案/);
  await shot('1-skills-zh-light-1280');

  await js("document.querySelector('details.sk-multi summary').click()");
  await until(() => js("document.querySelector('details.sk-multi').open"), 3000, 'open multi-project warning');
  assert.match(await js("document.querySelector('details.sk-multi .sk-multi-list').textContent"), /PO助手/);
  assert.equal(await js('document.documentElement.scrollWidth > innerWidth + 1'), false, '中文淺色 1280 不應有水平捲軸');

  // 4. 英文深色 1280 不跑版（寫入 aigile-theme 讓重載後真正套用深色主題）
  await js("localStorage.setItem('aigile-lang', 'en'); localStorage.setItem('aigile-switch-theme', 'dark'); location.reload();");
  await until(() => js("document.documentElement.lang === 'en' && document.documentElement.dataset.theme === 'dark' && !!document.querySelector('.sk-bar .sk-more')"), 8000, 'en dark reload');
  await sleep(300);
  assert.equal(await js('document.documentElement.scrollWidth > innerWidth + 1'), false, '英文深色 1280 不應有水平捲軸');
  await shot('2-skills-en-dark-1280');

  console.log('skills-layout-ui-test：全部通過');
} finally {
  await kit.stop();
}
