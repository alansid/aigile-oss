import { expect, type Page } from '@playwright/test';
import { react, test, type Server } from './server';

test.use({ locale: 'zh-TW', viewport: { width: 1280, height: 900 } });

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

async function tokenLogin(page: Page, server: Server, token: string, path = '/') {
  await page.goto(`${server.url}/login`);
  await page.evaluate(t => {
    localStorage.setItem('aigile-switch-token', t);
    localStorage.setItem('aigile-lang', 'zh');
  }, token);
  await page.goto(`${server.url}${path}`);
}

test('PLAT-804: 4 處日期選擇皆換成平台共用元件（無原生 date/datetime-local）', async ({ page, server }) => {
  test.skip(!react, '新版日期選擇只在 React 畫面');

  const boss = await apiJson(server, null, '/api/join', 'POST', { name: '林管理', role: 'PO' });
  expect(boss.status).toBe(201);
  const token = boss.json.token as string;
  const mate = await apiJson(server, null, '/api/join', 'POST', { name: '陳代理', role: 'PG' });
  expect(mate.status).toBe(201);

  const projects = await apiJson(server, token, '/api/projects');
  const project = projects.json.items[0] as { id: string; slug?: string };
  const slug = encodeURIComponent(project.slug || project.id);

  // 1. 看板篩選：點時間 → 自訂日期 → 平台 DatePicker（週一開頭、快捷「最近 7 天」、不能選未來）
  await tokenLogin(page, server, token, `/p/${slug}/work`);
  await page.locator('[data-tb-filter]:visible, [data-flt-toggle]:visible').first().click();
  await page.locator('[data-wf-open="time"]').click();
  await page.locator('[data-wf-pop="time"] input[value="custom"]').check();

  await expect(page.locator('input[type="date"], input[type="datetime-local"]')).toHaveCount(0);
  const boardRangeBtn = page.locator('[data-wf-pop="time"] [data-flt-m-from]');
  await expect(boardRangeBtn).toBeVisible();
  await boardRangeBtn.click();

  const pop = page.getByTestId('date-picker-popover');
  await expect(pop).toBeVisible();
  // 週一開頭中文星期
  await expect(pop.locator('.dp-wd')).toHaveText(['一', '二', '三', '四', '五', '六', '日']);
  // 快捷「最近 7 天」點了立刻套用並關閉
  await pop.locator('[data-dp-preset="7d"]').click();
  await expect(pop).toBeHidden();
  await expect(boardRangeBtn).toContainText('最近 7 天');

  // 點 × 清除不打開面板
  await page.locator('[data-wf-pop="time"] .dp-clear-x').click();
  await expect(pop).toBeHidden();
  await expect(boardRangeBtn).toContainText('選日期');

  // 2. 訊息篩選：自訂日期呈現膠囊、含開始／結束時:分與「完成」鈕
  await page.goto(`${server.url}/p/${slug}/messages`);
  await page.locator('.tb-filter-btn:visible').first().click();
  const msgDrawer = page.locator('#msg-flt-drawer');
  await msgDrawer.getByRole('button', { name: '時間' }).click();
  await page.locator('.ui-sel-opt', { hasText: '自訂日期' }).click();

  await expect(page.locator('input[type="date"], input[type="datetime-local"]')).toHaveCount(0);
  const msgPill = msgDrawer.locator('[data-flt-m-from]');
  await expect(msgPill).toBeVisible();
  await msgPill.click();
  await expect(pop).toBeVisible();
  await expect(pop.locator('[data-dp-time="from"]')).toBeVisible();
  await expect(pop.locator('[data-dp-time="to"]')).toBeVisible();
  await expect(pop.locator('[data-dp-done]')).toBeVisible();
  await pop.locator('[data-dp-preset="today"]').click();
  await expect(pop).toBeHidden();

  // 3. 個人設定 › 代理同意：單日＋時間、過去反灰、快捷「到今天下班／到明天／到這週五」
  await page.getByTestId('avatar-button').first().click();
  await page.getByRole('menuitem', { name: /個人設定/ }).click();
  await page.locator('#st-delegation').click();

  await expect(page.locator('input[type="date"], input[type="datetime-local"]')).toHaveCount(0);
  const fromBtn = page.locator('[data-del-from]');
  const untilBtn = page.locator('[data-del-until]');
  await expect(fromBtn).toContainText('現在');
  await untilBtn.click();
  await expect(pop).toBeVisible();
  await expect(pop.locator('[data-del-preset="today"]')).toBeVisible();
  await expect(pop.locator('[data-del-preset="tomorrow"]')).toBeVisible();
  await expect(pop.locator('[data-del-preset="friday"]')).toBeVisible();
  await pop.locator('[data-del-preset="tomorrow"]').click();
  await expect(pop).toBeHidden();
  await expect(untilBtn).toContainText('18:00');

  // 4. 管理員設定 › 還原資料 › 管理稽核：合併單一日期範圍欄
  await page.goto(`${server.url}/admin/audit`);
  await page.locator('[data-management-audit]').click();
  const auditDialog = page.getByRole('dialog');
  await expect(auditDialog.locator('input[type="date"], input[type="datetime-local"]')).toHaveCount(0);
  const auditDateBtn = auditDialog.locator('[data-audit-date]');
  await expect(auditDateBtn).toBeVisible();
  await auditDateBtn.click();
  await expect(pop).toBeVisible();
  await pop.locator('[data-dp-preset="30d"]').click();
  await expect(pop).toBeHidden();
  await expect(auditDateBtn).toContainText('最近 30 天');
});
