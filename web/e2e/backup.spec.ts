// 原 scripts/backup-ui-test.js：下載備份、在空站匯入（含中斷續作）、匯入後重設登入
import fs from 'node:fs';
import { expect } from '@playwright/test';
import { test } from './server';
import { noHScroll, ok, request, tokenLogin } from './settings-helpers';

test('備份：下載成一個 JSON、不含登入碼；在空站匯入、中斷用原檔續作、重設登入', async ({
  page,
  server,
  other,
}) => {
  test.setTimeout(90_000);
  const join = (name: string, role: string) => ok(server, null, '/api/join', 'POST', { name, role });
  const boss = (await join('王小明', 'PO')).token;
  const chen = (await join('陳大文', 'PG')).token;
  await ok(server, boss, '/api/cards', 'POST', { requestId: 'c1', project: '預設專案', title: '搬家測試卡' });
  for (let i = 0; i < 30; i++) {
    await ok(server, boss, '/api/messages', 'POST', {
      requestId: `m${i}`,
      project: '預設專案',
      text: `訊息 ${i}`,
    });
  }
  expect((await request(server, chen, '/api/admin/backup/status')).status).toBe(403);

  await page.setViewportSize({ width: 375, height: 800 });
  await tokenLogin(page, server, boss, '/admin/system');
  const button = page.locator('[data-bk="export"]');
  await expect(page.locator('#page-work')).toContainText('這個站已經有資料，不能匯入');
  expect(await noHScroll(page)).toBe(true);

  const downloading = page.waitForEvent('download');
  await button.click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^aigile-backup-\d{4}-\d{2}-\d{2}\.json$/);
  await expect(page.locator('#bk-msg')).toContainText('備份完成');
  await expect(page.locator('.pm-card', { has: button }).locator('#bk-msg')).toHaveCount(1);

  const json = fs.readFileSync(await download.path(), 'utf8');
  const backup = JSON.parse(json);
  expect(backup.format).toBe('aigile-backup');
  const plan = await ok(server, boss, '/api/admin/backup?files=1');
  const count = (name: string) => plan.tables.find((t: { name: string }) => t.name === name).count;
  expect(backup.tables.messages.length).toBe(count('messages'));
  expect(backup.tables.messages.length).toBeGreaterThanOrEqual(30);
  expect(backup.tables.cards.length).toBe(count('cards'));
  expect(json.includes(boss) || json.includes(chen)).toBe(false);

  // 新站匯入
  const code = (await ok(other, null, '/api/join', 'POST', { name: '新站管理員', role: 'PO' })).token;
  const me = (await ok(other, null, '/api/auth/code', 'POST', { code })).token;
  await tokenLogin(page, other, me, '/admin/system');
  const input = page.locator('[data-bk-file]');
  const pick = (content: string) =>
    input.setInputFiles({
      name: 'aigile-backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(content),
    });
  await expect(input).toBeAttached();
  await pick(json);
  const dialog = page.locator('.modal').last();
  await expect(dialog).toContainText('成員 2 位（人類 2、AI 0）');
  await expect(dialog).toContainText('你會變成備份裡的群組管理員（名字：王小明）');
  const local = await page.evaluate(iso => {
    const d = new Date(iso);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }, backup.exportedAt);
  await expect(dialog).toContainText(`${local} 匯出`);

  // 第一次收尾前斷線：資料列已寫進去，還原回合留著
  await page.route('**/api/admin/restore/finish', route => route.abort(), { times: 1 });
  await dialog.getByRole('button', { name: '匯入', exact: true }).click();
  await expect(page.locator('#bk-msg')).toContainText('匯入失敗');
  const interrupted = await ok(other, me, '/api/admin/backup/status');
  expect(interrupted.restoring).toBe(true);
  expect(interrupted.restoreId).toBeTruthy();
  expect(interrupted.backupDigest).toMatch(/^[a-f0-9]{64}$/);

  await page.goto(`${other.url}/admin/system`);
  await expect(page.locator('[data-restore-lock]')).toBeVisible();
  await expect(input).toBeAttached();
  await pick(`${json} `);
  await expect(page.locator('body')).toContainText('請選擇開始這次還原時使用的原備份檔。');
  expect((await ok(other, me, '/api/admin/backup/status')).restoreId).toBe(interrupted.restoreId);

  const calls: { path: string; id: unknown }[] = [];
  page.on('request', r => {
    const path = new URL(r.url()).pathname;
    if (!path.startsWith('/api/admin/restore/')) return;
    calls.push({ path, id: path.endsWith('/doc') ? null : r.postDataJSON()?.restoreId });
  });
  await pick(json);
  await page.locator('.modal').last().getByRole('button', { name: '繼續還原' }).click();
  await expect(page.locator('#bk-msg')).toContainText('匯入完成');
  await expect(page.locator('.pm-card', { has: input }).locator('#bk-msg')).toHaveCount(1);
  expect(calls.some(x => x.path.endsWith('/rows'))).toBe(true);
  expect(calls.some(x => x.path.endsWith('/finish'))).toBe(true);
  expect(calls.some(x => x.path.endsWith('/begin'))).toBe(false);
  expect(calls.filter(x => !x.path.endsWith('/doc')).every(x => x.id === interrupted.restoreId)).toBe(true);

  await expect.poll(async () => (await request(other, me, '/api/me')).body?.name).toBe('王小明');
  const cards = await ok(other, me, `/api/cards?project=${encodeURIComponent('預設專案')}`);
  expect(cards.items.map((c: { title: string }) => c.title)).toContain('搬家測試卡');

  // 陳大文的登入不在備份裡：成員頁「依成員」標出來，點進去能重設登入
  await page.waitForTimeout(2500); // 匯入完會自動重新整理
  await page.goto(`${other.url}/members`);
  await page.locator('[data-pm-view="byMember"]').click();
  const row = page.locator('.pm-li', { hasText: '陳大文' });
  await expect(row).toContainText('要重設登入');
  await row.click();
  await expect(page.locator('[data-pm-reset]').first()).toBeVisible();
  expect(await noHScroll(page)).toBe(true);
});
