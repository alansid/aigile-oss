// 看板甲畫面測試共用：建人、AI、卡片，並直接問伺服器核對
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, type Page } from '@playwright/test';
import { admin, passwordLogin, type Server } from './server';

// 測試只讀伺服器回應裡要核對的欄位
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function call<T = any>(
  server: Server,
  token: string,
  path: string,
  method = 'GET',
  body?: unknown,
): Promise<T> {
  const response = await fetch(server.url + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(`${method} ${path} ${response.status} ${JSON.stringify(data)}`);
  return data as T;
}

export async function setup(server: Server, projects: string[] = ['預設專案']) {
  const token = await server.createAdmin();
  const me = await call(server, token, '/api/me');
  const existing = (await call(server, token, '/api/projects')).items.map(
    (p: { name: string }) => p.name,
  ) as string[];
  for (const name of projects.filter(p => !existing.includes(p)))
    await call(server, token, '/api/projects', 'POST', { name });
  const ai = await call(server, token, '/api/my-ais', 'POST', {
    projects,
    roleKey: 'PG',
    role: 'PG',
    name: '程式助手',
    duties: 'x',
    style: 'x',
    autonomy: 'x',
    mustConfirm: 'x',
    handoff: 'x',
  });
  return {
    token,
    meId: me.participantId as string,
    ai: ai.token as string,
    aiId: ai.participantId as string,
  };
}

/** 直接改這支測試的暫存庫（造舊時間、大量卡片這類 API 做不出來的狀態） */
export function sql(server: Server, query: string, ...values: (string | number | null)[]) {
  const db = new DatabaseSync(path.join(server.dataDir, 'switch.db'));
  try {
    db.prepare(query).run(...values);
  } finally {
    db.close();
  }
}

let seq = 0;
export const requestId = () => `req_board_${Date.now()}_${++seq}`;

/** AI 做完交給人驗收的卡 */
export async function reviewCard(
  server: Server,
  s: { ai: string; aiId: string; meId: string },
  project: string,
  title: string,
) {
  const card = await call(server, s.ai, '/api/cards', 'POST', {
    requestId: requestId(),
    project,
    title,
    ownerId: s.aiId,
    status: '進行中',
  });
  return call(server, s.ai, `/api/cards/${card.cardId}`, 'PATCH', {
    status: '待確認',
    waitForId: s.meId,
    version: card.version,
  });
}

export async function openApp(page: Page, server: Server, path = '/', lang = 'zh') {
  await page.addInitScript(l => localStorage.setItem('aigile-lang', l), lang);
  await page.goto(server.url);
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  if (path !== '/') await page.goto(server.url + path);
}
