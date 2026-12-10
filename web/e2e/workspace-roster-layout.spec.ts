import { expect, type Page } from '@playwright/test';
import { react, test, type Server } from './server';

test.use({ locale: 'zh-TW', viewport: { width: 1280, height: 800 } });

async function tokenLogin(page: Page, server: Server, token: string, path = '/') {
  await page.goto(`${server.url}/login`);
  await page.evaluate(t => localStorage.setItem('aigile-switch-token', t), token);
  await page.goto(`${server.url}${path}`);
}

async function joinMember(server: Server, name: string, role: string) {
  const res = await fetch(`${server.url}/api/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, role }),
  });
  expect(res.status).toBe(201);
  return (await res.json()) as { token: string; participant: { participantId: string; name: string } };
}

test('workspace-roster-layout: 管理員設定工作區成員頁標題在上、清單整寬在下且每人一列', async ({
  page,
  server,
}, testInfo) => {
  const admin = await joinMember(server, '系統管理員', 'PO');
  await joinMember(server, '王小明', 'PG');
  await joinMember(server, '陳大文', 'UX');

  await tokenLogin(page, server, admin.token, '/admin/roster');
  const panel = page.locator('[data-workspace-roster-panel]');
  await expect(panel).toBeVisible();
  await expect(page.getByRole('heading', { name: '工作區成員與角色' })).toBeVisible();

  await page.screenshot({ path: testInfo.outputPath('roster-1280.png') });

  // 驗證標題列與成員清單為上下排列（清單的 top >= 標題的 bottom），且清單寬度填滿面板
  const panelBox = await panel.boundingBox();
  const headBox = await panel.locator('> div').first().boundingBox();
  const listBox = await panel.locator('> div').nth(1).boundingBox();
  expect(panelBox).toBeTruthy();
  expect(headBox).toBeTruthy();
  expect(listBox).toBeTruthy();
  expect(listBox!.y).toBeGreaterThanOrEqual(headBox!.y + headBox!.height - 2);
  expect(listBox!.width).toBeGreaterThan(panelBox!.width * 0.85);

  // 每位成員應為單一橫列（不應因下拉寬度 100% 折成 3 行）
  const firstRowBox = await panel.locator('[data-ws-roster-person]').first().boundingBox();
  expect(firstRowBox).toBeTruthy();
  expect(firstRowBox!.height).toBeLessThanOrEqual(68);
});

void react;
