// 原 scripts/project-models-ui-test.js（已刪）：模型設定各專案自己設定（總覽與搬家提示、負責人可編輯、成員唯讀、雲端 AI 先選專案）
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, type Page } from '@playwright/test';
import { react, test, type Server } from './server';
import { noHScroll, ok, tokenLogin } from './settings-helpers';

/** 舊版留下的全站設定：一組有雲端 AI 在用、一組沒人用（伺服器第一次用到時搬到專案） */
function seedOldConnections(server: Server, aiId: string) {
  const db = new DatabaseSync(path.join(server.dataDir, 'switch.db'));
  try {
    const add = db.prepare(
      `INSERT INTO model_connections (id, name, kind, url, key_enc, key_last4, models, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'v1:x:y', ?, ?, 'ok', 'x', 'x')`,
    );
    add.run('mc_old', '舊的地端', 'custom', 'http://127.0.0.1:9/v1', 'AB12', '["qwen2.5:14b"]');
    add.run(
      'mc_unused',
      '沒人用的',
      'gemini',
      'https://generativelanguage.googleapis.com/v1beta/openai/',
      'CD34',
      '["m"]',
    );
    db.prepare(
      "INSERT INTO cloud_agents (ai_id, connection_id, model, token_enc) VALUES (?, 'mc_old', 'qwen2.5:14b', '')",
    ).run(aiId);
  } finally {
    db.close();
  }
}

async function openCloudAi(page: Page, server: Server, token: string) {
  // 先開總覽再站內換頁：React 直接開 /my-ai 且名下沒有 AI 時，上方列的「新增 AI」不會出現（外框／我的 AI 的問題）
  await tokenLogin(page, server, token, '/hub');
  await expect(page.locator('#app')).toBeVisible();
  await page.evaluate(() => {
    history.pushState({}, '', '/my-ai');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await page
    .locator('[data-tb-go="#ai-new"]:visible, #ai-new:visible, [data-testid="ai-new"]:visible')
    .first()
    .click();
  const cloud = page.locator('[data-where="cloud"], [data-testid="ai-where-cloud"]');
  await expect(cloud).toBeEnabled();
  await cloud.click();
}

test('專案模型設定：總覽、負責人編輯、成員唯讀、雲端 AI 只用本專案設定、窄版與英文', async ({
  page,
  server,
}) => {
  const join = (name: string, role: string) => ok(server, null, '/api/join', 'POST', { name, role });
  const liu = (await join('劉昱志', 'PO')).token;
  const lead = await join('林小安', 'SM');
  const chen = await join('陳小明', '業務');
  const second: string = (await ok(server, liu, '/api/projects', 'POST', { name: '另一個專案' })).id;
  const assign = (id: string, projects: string[]) =>
    ok(server, liu, `/api/participants/${id}/projects`, 'PUT', { projects });
  await assign(lead.participant.participantId, ['預設專案', second]);
  await assign(chen.participant.participantId, ['預設專案']);
  await ok(server, liu, '/api/members/matrix', 'PUT', {
    changes: [{ id: lead.participant.participantId, leaderOf: ['預設專案', second] }],
  });
  const old = await ok(server, liu, '/api/my-ais', 'POST', {
    name: '舊雲端助理',
    projects: ['預設專案'],
    roleKey: 'PO',
    role: 'PO',
    duties: '整理',
    style: '簡短',
    autonomy: '中',
    mustConfirm: '無',
    handoff: '寫清楚',
  });
  seedOldConnections(server, old.participantId);

  const settings = '/p/main/settings/models';
  const panel = page.locator('#mc-proj');
  const openProjectModels = async (token: string) => {
    await tokenLogin(page, server, token, settings);
    await expect(panel.locator('.mc-row')).toBeVisible();
  };

  // 1. 管理員總覽
  await page.setViewportSize({ width: 1280, height: 900 });
  await tokenLogin(page, server, liu, '/admin/models');
  const overview = page.locator('.mc-page');
  await expect(page.locator('.mc-over')).toBeVisible();
  await expect(overview).toContainText(
    '模型設定已改成各專案自己設定（11/26）。原本的「舊的地端」已搬到有雲端 AI 在用的「預設專案」，金鑰不變，雲端 AI 不用重設。',
  );
  // 舊版寫「專案 ⚙ › 模型設定」，React 寫「專案的「設定 › 模型設定」」
  await expect(overview).toContainText(/金鑰改在(?:「專案 ⚙ › 模型設定」|專案的「設定 › 模型設定」)設定/);
  await expect(overview).toContainText(/還沒搬的舊全站設定 · 1[\s\S]*沒人用的/);
  await expect(page.locator('.mc-page [data-mc="new"]')).toHaveCount(0);
  await expect(page.locator('.mc-over tbody tr', { hasText: '預設專案' })).toHaveText(/預設專案\s*1\s*1\s*0/);
  await page.locator('[data-mcadm="seen"]').click();
  await expect(page.locator('.mc-moved')).toHaveCount(0);

  // 2. 負責人可編輯
  await openProjectModels(lead.token);
  await expect(page.locator('.settings-content h2')).toContainText('模型設定');
  await expect(panel).toContainText(
    '只有專案負責人和管理員能新增、換金鑰、刪除。這個專案的雲端 AI 只能用這裡的設定。',
  );
  await expect(panel).toContainText(/舊的地端[\s\S]*1 隻 AI[\s\S]*金鑰 ••••AB12[\s\S]*今天 0 輪 · 0 token/);
  await expect(panel).toContainText('費用算在這個專案貼的金鑰上，用量也記在本專案。');
  await expect(panel).toContainText(/變更紀錄[\s\S]*系統[\s\S]*從全站設定搬過來：舊的地端（••••AB12）/);
  await expect(panel.locator('[data-mc="new"]')).toBeVisible();
  await expect(panel.locator('[data-mc="edit"]')).toBeVisible();
  expect(await panel.innerText(), '時間不顯示秒數').not.toMatch(/\d{2}:\d{2}:\d{2}/);
  await panel.locator('[data-mc="new"]').click();
  await expect(page.locator('.settings-panel #mc-form')).toBeVisible();
  await page.locator('.settings-panel [data-mc="back"]').click();
  await expect(panel.locator('.mc-row')).toBeVisible();

  // 成員唯讀：看得到用量，看不到末 4 碼、紀錄、按鈕
  await openProjectModels(chen.token);
  await expect(panel).toContainText('只有專案負責人（林小安）和管理員能改。要新增或換金鑰請找他們。');
  await expect(panel).toContainText(
    /舊的地端[\s\S]*1 隻 AI[\s\S]*自訂 OpenAI 相容[\s\S]*qwen2\.5:14b[\s\S]*今天 0 輪/,
  );
  await expect(panel).not.toContainText('••••');
  await expect(panel).not.toContainText('AB12');
  await expect(panel).not.toContainText('變更紀錄');
  await expect(panel.locator('[data-mc]')).toHaveCount(0);

  // 3. 新增雲端 AI：先選專案，模型只列那個專案的
  await openCloudAi(page, server, lead.token);
  await expect(page.locator('.cloud-proj label')).toHaveText(['預設專案', '另一個專案']);
  await expect(page.locator('.new-ai-proj:visible')).toHaveCount(0); // 雲端不顯示多選專案
  const project = (value: string) => page.locator(`.cloud-proj input[value="${value}"]`);
  await project('預設專案').check();
  const choice = react ? page.locator('.cloud-model .ui-sel-btn') : page.locator('[name="cloudChoice"]');
  await expect(react ? choice : choice.locator('option')).toContainText(
    react ? '舊的地端 · qwen2.5:14b · 私人模型' : ['舊的地端 · qwen2.5:14b · 私人模型'],
  );
  await expect(page.locator('.cloud-model-hint')).toContainText(
    '預設專案的模型設定。費用算在這個專案的金鑰上。',
  );
  const submit = page.locator('button[type="submit"][form="ai-form"]');
  await project(second).check();
  await expect(page.locator('.cloud-model:visible')).toHaveCount(0);
  await expect(page.locator('.cloud-empty')).toContainText(
    '另一個專案還沒有模型設定，雲端 AI 要先有一組金鑰才能用。',
  );
  await expect(page.locator('.cloud-empty')).toContainText('去設定模型 ›');
  await expect(submit).toBeDisabled();
  await project('預設專案').check();
  await expect(submit).toBeEnabled();
  await page.locator('#ai-form [name="name"]').fill('專案助理');
  await submit.click();
  const mine = async () =>
    (await ok(server, lead.token, '/api/my-ais')).items.find((x: { name: string }) => x.name === '專案助理');
  await expect.poll(async () => (await mine())?.projects).toEqual(['預設專案']);

  // 4. 375
  await page.setViewportSize({ width: 375, height: 812 });
  await openProjectModels(chen.token);
  expect(await noHScroll(page), '375 成員').toBe(true);
  await openProjectModels(lead.token);
  expect(await noHScroll(page), '375 負責人').toBe(true);
  await expect(panel.locator('.mc-log')).toBeHidden();
  await expect(panel.locator('.mc-log-list li').first()).toHaveText(
    /^\d+\/\d+ \d{2}:\d{2} · 系統[^從]*從全站設定搬過來：舊的地端（••••AB12）$/,
  );
  await tokenLogin(page, server, liu, '/admin/models');
  await expect(page.locator('.mc-over-list')).toBeVisible();
  expect(await noHScroll(page), '375 總覽').toBe(true);
  await expect(page.locator('.mc-over')).toBeHidden();
  await expect(page.locator('.mc-over-list li', { hasText: '預設專案' })).toHaveText(
    /^預設專案\s*1 組設定 · 2 隻雲端 AI · 今天 0 token$/,
  );
  await expect(page.locator('.mc-over-list li', { hasText: '另一個專案' })).toContainText('還沒有設定');

  // 5. 英文 375
  await page.evaluate(() => localStorage.setItem('aigile-lang', 'en'));
  await openProjectModels(lead.token);
  await expect(panel).toContainText('Only project leads and admins can add, replace keys or delete.');
  await expect(panel).toContainText(/Today: 0 turns · 0 tokens/);
  await expect(panel).toContainText('Moved from site-wide settings: 舊的地端 (••••AB12)');
  await expect(panel).toContainText('System');
  expect(await noHScroll(page), '英文 375 負責人').toBe(true);
  const chinese = (await panel.innerText())
    .split('\n')
    .filter(line => /[一-鿿]/.test(line) && !line.includes('舊的地端'));
  expect(chinese, '英文負責人頁沒有漏翻').toEqual([]);
  await expect(page.locator('.settings-mobile-back')).toHaveText('‹ Project settings');
  // React 窄版沒有「新增 AI」入口（外框／我的 AI），寬版打開表單後再縮到 375
  await page.setViewportSize({ width: 1280, height: 900 });
  await openCloudAi(page, server, lead.token);
  await page.setViewportSize({ width: 375, height: 812 });
  await project(second).check();
  await expect(page.locator('.cloud-empty')).toContainText(
    'has no model settings yet. A cloud AI needs a key first.',
  );
  expect(await noHScroll(page), '英文 375 新增 AI').toBe(true);
});
