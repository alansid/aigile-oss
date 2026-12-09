import { expect, type Page } from '@playwright/test';
import { react, test, type Server } from './server';

test.use({ locale: 'zh-TW', viewport: { width: 1280, height: 900 } });

async function tokenLogin(page: Page, server: Server, token: string, path = '/') {
  await page.goto(`${server.url}/login`);
  await page.evaluate(t => localStorage.setItem('aigile-switch-token', t), token);
  await page.goto(`${server.url}${path}`);
}

async function apiJson(
  server: Server,
  token: string | null,
  urlPath: string,
  method = 'GET',
  body?: unknown,
) {
  const res = await fetch(`${server.url}${urlPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  return { status: res.status, json };
}

async function mcpCall(server: Server, token: string, name: string, args: Record<string, unknown>) {
  const { status, json } = await apiJson(server, token, '/api/mcp', 'POST', {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name, arguments: args },
  });
  expect(status).toBe(200);
  const text = json.result.content[0].text as string;
  return json.result.isError ? { isError: true, text } : JSON.parse(text);
}

const SAMPLE_LIGHT_LOW_MUTED = {
  '--bg': '#eef5f0',
  '--surface': '#ffffff',
  '--surface-2': '#e4efe7',
  '--border': '#c5dacb',
  '--text': '#14261c',
  '--muted': '#a7c3b2', // 低對比，驗證自動微調說明
  '--primary': '#1f6f4a',
  '--primary-text': '#ffffff',
  '--human-bg': '#dcfce7',
  '--human-text': '#166534',
  '--human-border': '#bbf7d0',
  '--mention': '#166534',
  '--quote-bg': '#f1ead2',
  '--sb-bg': '#153224',
  '--sb-card': '#1c4230',
  '--sb-line': '#24523c',
  '--sb-text': '#ecf7f0',
  '--sb-muted': '#a7cbb7',
  '--sb-active': '#6ee7b7',
  '--sb-bar': '#34d399',
};

const SAMPLE_DARK = {
  '--bg': '#0c1611',
  '--surface': '#13221a',
  '--surface-2': '#1b2f24',
  '--border': '#294435',
  '--text': '#e6f4ec',
  '--muted': '#9ec0ad',
  '--primary': '#34d399',
  '--primary-text': '#06281a',
  '--human-bg': '#123524',
  '--human-text': '#86efac',
  '--human-border': '#1e5238',
  '--mention': '#6ee7b7',
  '--quote-bg': '#222b1e',
  '--sb-bg': '#09110d',
  '--sb-card': '#112018',
  '--sb-line': '#1d3427',
  '--sb-text': '#e6f4ec',
  '--sb-muted': '#9ec0ad',
  '--sb-active': '#6ee7b7',
  '--sb-bar': '#34d399',
};

async function openLookSettings(page: Page) {
  await page.getByTestId('avatar-button').first().click();
  await page.getByRole('menuitem', { name: /個人設定/ }).click();
}

test('PLAT-791: 用平台上已接好的 AI 設計風格（無雲端 AI 連線完整流程）', async ({ page, server }) => {
  const joined = await apiJson(server, null, '/api/join', 'POST', { name: '林風格', role: 'UX' });
  expect(joined.status).toBe(201);
  const humanToken = joined.json.token as string;

  const projectsRes = await apiJson(server, humanToken, '/api/projects');
  const projectId = (projectsRes.json.items[0]?.id as string) || '預設專案';

  const mkAi = async (name: string, roleKey: string, role: string, online: boolean) => {
    const r = await apiJson(server, humanToken, '/api/my-ais', 'POST', {
      projects: [projectId],
      roleKey,
      role,
      name,
      duties: '設計與開發',
      style: '簡潔',
      autonomy: '高',
      mustConfirm: '部署',
      handoff: '回報',
    });
    expect(r.status).toBe(201);
    const token = r.json.token as string;
    if (online) {
      const ping = await apiJson(server, token, '/api/me');
      expect(ping.status).toBe(200);
    }
    return { id: r.json.participantId as string, token, name };
  };

  const ai1 = await mkAi('小綠設計', 'UX', '設計', true);
  await mkAi('阿藍助手', 'PG', '程式開發', true);
  await mkAi('離線助手', 'QA', '測試', false);

  await tokenLogin(page, server, humanToken);
  await openLookSettings(page);

  // 未設定雲端 AI，但有自有 AI -> 入口可直接點選
  const addBtn = page.getByTestId('ask-ai-style-btn');
  await expect(addBtn).toBeEnabled();
  await expect(addBtn).toContainText('打一句話，AI 幫你配色');
  await addBtn.click();

  await expect(page.getByRole('heading', { name: '請 AI 設計風格' })).toBeVisible();

  // 打開「請哪隻 AI 做」選單，檢查分組：在線可選、不在線反灰、沒有雲端 AI 選項
  await page.getByTestId('ai-picker-trigger').click();
  const menu = page.getByTestId('ai-picker-menu');
  await expect(menu.getByText('在線（最近在線的排前面）')).toBeVisible();
  await expect(menu.getByText('不在線（選不了）')).toBeVisible();
  await expect(menu.getByText('雲端 AI')).toHaveCount(0);
  await expect(menu.getByRole('option', { name: /離線助手/ })).toBeDisabled();

  // 選「小綠設計」
  await menu.getByRole('option', { name: /小綠設計/ }).click();

  // 選範例並送出
  await page.getByRole('button', { name: '森林系淺綠護眼，側欄深綠' }).click();
  await page.getByRole('button', { name: '產生', exact: true }).click();

  // 進入 4 步驟等待畫面
  const waiting = page.getByTestId('ai-style-waiting');
  await expect(waiting).toBeVisible();
  await expect(waiting).toContainText('已交給 小綠設計');

  // 真實 AI 透過 MCP 工具 op=read 接單 -> 步驟 2 亮起
  const readJob = await mcpCall(server, ai1.token, 'aigile_theme_design', { op: 'read' });
  expect(readJob.job?.jobId).toMatch(/^thm_/);
  await expect(waiting.locator('li.is-done')).toHaveCount(2, { timeout: 6000 });

  // 真實 AI 透過 MCP 工具 op=submit 交回配色 -> 預覽不重整自動出現
  const submitted = await mcpCall(server, ai1.token, 'aigile_theme_design', {
    op: 'submit',
    jobId: readJob.job.jobId,
    name: '森林晨霧',
    description: '柔和鼠尾草綠搭配深森側欄',
    radius: '12px',
    light: SAMPLE_LIGHT_LOW_MUTED,
    dark: SAMPLE_DARK,
  });
  expect(submitted.ok).toBe(true);

  await expect(page.getByTestId('ai-style-result')).toBeVisible({ timeout: 6000 });
  await expect(page.getByTestId('ai-style-done-meta')).toContainText('由 小綠設計 設計');
  await expect(page.getByTestId('ai-style-done-meta')).toContainText('預覽已自動出現');
  await expect(page.getByTestId('ai-contrast-adjusted')).toContainText('淺色次要文字');

  // 套用並儲存
  await page.getByRole('button', { name: '套用並儲存' }).click();
  await expect(page.getByText('我的風格 1 / 3')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-style', /^custom:/);
});

test('PLAT-791: 全離線提示、AI 格式錯保留輸入、以及進行中重開提示', async ({ page, server }) => {
  const joined = await apiJson(server, null, '/api/join', 'POST', { name: '陳測試', role: 'PG' });
  expect(joined.status).toBe(201);
  const humanToken = joined.json.token as string;

  const projectsRes = await apiJson(server, humanToken, '/api/projects');
  const projectId = (projectsRes.json.items[0]?.id as string) || '預設專案';

  // 先建立一隻離線 AI
  const offAi = await apiJson(server, humanToken, '/api/my-ais', 'POST', {
    projects: [projectId],
    roleKey: 'PG',
    role: '程式開發',
    name: '睡覺助手',
    duties: 'x',
    style: 'x',
    autonomy: 'x',
    mustConfirm: 'x',
    handoff: 'x',
  });
  expect(offAi.status).toBe(201);
  const aiToken = offAi.json.token as string;

  await tokenLogin(page, server, humanToken);
  await openLookSettings(page);
  await page.getByTestId('ask-ai-style-btn').click();

  // E1: 全部離線提示 + 產生反灰
  await expect(page.getByTestId('ai-all-offline-hint')).toContainText('你的 AI 現在都不在線');
  await expect(page.getByRole('button', { name: '產生', exact: true })).toBeDisabled();

  // 喚醒 AI，重開視窗後可正常送出
  await apiJson(server, aiToken, '/api/me');
  await page.getByRole('button', { name: '關閉' }).last().click();
  await page.getByTestId('ask-ai-style-btn').click();

  await page.locator('#ai-style-prompt').fill('暖秋奶茶風格');
  await page.getByRole('button', { name: '產生', exact: true }).click();
  await expect(page.getByTestId('ai-style-waiting')).toBeVisible();

  // E4: 關閉視窗後再打開 -> 顯示「已經有一件設計進行中」
  await page.getByRole('button', { name: '關閉' }).last().click();
  await page.getByTestId('ask-ai-style-btn').click();
  await expect(page.getByTestId('ai-style-existing-job')).toContainText('已經有一件設計進行中');
  await page.getByRole('button', { name: '回到那一件' }).click();
  await expect(page.getByTestId('ai-style-waiting')).toBeVisible();

  // D3: AI 回格式錯誤 -> 顯示錯誤且輸入保留
  const pending = await mcpCall(server, aiToken, 'aigile_theme_design', { op: 'read' });
  const bad = await mcpCall(server, aiToken, 'aigile_theme_design', {
    op: 'submit',
    jobId: pending.job.jobId,
    name: '缺漏',
    light: { '--bg': '#ffffff' },
    dark: {},
  });
  expect(bad.isError).toBe(true);

  await expect(page.getByTestId('ai-style-error')).toBeVisible({ timeout: 6000 });
  await expect(page.getByTestId('ai-style-error')).toContainText('格式有問題');
  await expect(page.locator('#ai-style-prompt')).toHaveValue('暖秋奶茶風格');
});

void react;
