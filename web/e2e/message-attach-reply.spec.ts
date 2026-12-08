// 訊息帶附件：每個檔只出現一次，滑過出現的「回覆」不蓋到附件（PLAT-581；舊畫面的單一檔案卡片版面另算，這裡只測新版）
import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { call, openApp, requestId, setup } from './board-helpers';
import { react, test } from './server';

const PROJECT = encodeURIComponent('預設專案');

test('帶附件的訊息：附件不重複、回覆列不疊在附件上', async ({ page, server }) => {
  test.skip(!react, '舊畫面是另一種附件卡片版面');
  const s = await setup(server);
  const up = async (name: string) => {
    const r = await fetch(
      `${server.url}/api/files?name=${name}&declared=true&post=false&project=${PROJECT}`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${s.token}`, 'Content-Type': 'application/octet-stream' },
        body: Buffer.from('hello'),
      },
    );
    return ((await r.json()) as { file: { fileId: string } }).file.fileId;
  };
  const names = [
    'quarterly-operations-report-and-budget-review-meeting-minutes-final.txt',
    'customer-interview-transcripts-and-analysis-summary-revised-version.txt',
    'release-checklist-and-rollback-plan-for-production.txt',
  ];
  const single = await up('single-note.txt');
  const many = [];
  for (const n of names) many.push(await up(n));
  const post = (text: string, fileIds: string[], requestId: string) =>
    fetch(`${server.url}/api/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${s.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ project: '預設專案', text, fileIds, requestId }),
    });
  expect((await post('一個附件', [single], 'att-1')).status).toBe(201);
  expect((await post('三個附件', many, 'att-3')).status).toBe(201);

  await openApp(page, server, '/p/main/messages');
  for (const [text, count] of [
    ['一個附件', 1],
    ['三個附件', 3],
  ] as const) {
    const row = page.locator('[data-testid="msg-item"]').filter({ hasText: text }).first();
    await expect(row).toBeVisible();
    await expect(row.locator('a[download]')).toHaveCount(count);
    await row.hover();
    const foot = (await row.locator('.msg-foot').boundingBox())!;
    for (const chip of await row.locator('a[download]').all()) {
      const b = (await chip.boundingBox())!;
      const overlap =
        Math.min(b.x + b.width, foot.x + foot.width) > Math.max(b.x, foot.x) &&
        Math.min(b.y + b.height, foot.y + foot.height) > Math.max(b.y, foot.y);
      expect(overlap, `${text}：回覆列蓋到附件`).toBe(false);
    }
  }
  const singleRow = page.locator('[data-testid="msg-item"]').filter({ hasText: '一個附件' }).first();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    singleRow.locator('a[download]').click(),
  ]);
  expect(download.suggestedFilename()).toBe('single-note.txt');
  expect(await readFile((await download.path())!, 'utf8')).toBe('hello');
});

test('訊息圖片與附件清單在新分頁顯示原圖', async ({ page, server }) => {
  test.skip(!react, 'React only');
  const s = await setup(server);
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/6XcAAAAASUVORK5CYII=',
    'base64',
  );
  const upload = await fetch(
    `${server.url}/api/files?name=preview.png&declared=true&post=false&project=${PROJECT}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${s.token}` },
      body: png,
    },
  );
  expect(upload.status).toBe(201);
  const { file } = (await upload.json()) as { file: { fileId: string } };
  const message = await call(server, s.token, '/api/messages', 'POST', {
    project: '預設專案',
    text: '圖片附件',
    fileIds: [file.fileId],
    requestId: requestId(),
  });
  await openApp(page, server, '/p/main/messages');
  const image = page.locator(`#msg-${message.messageId} a[aria-label="preview.png"]`);
  await expect(image).toHaveAttribute('target', '_blank');
  const [popup] = await Promise.all([page.waitForEvent('popup'), image.click()]);
  await popup.waitForLoadState();
  expect(await popup.evaluate(() => document.contentType)).toBe('image/png');
  await popup.close();
  await page.goto(`${server.url}/p/main/files`);
  await page.locator('[data-tb-files-tab="att"]:visible, [data-files-tab="att"]:visible').first().click();
  const fileLink = page.getByRole('link', { name: 'preview.png' });
  await expect(fileLink).toBeVisible();
  const [filePopup] = await Promise.all([page.waitForEvent('popup'), fileLink.click()]);
  await filePopup.waitForLoadState();
  expect(await filePopup.evaluate(() => document.contentType)).toBe('image/png');
  await filePopup.close();
});
