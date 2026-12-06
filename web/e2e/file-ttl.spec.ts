// 原 scripts/file-ttl-ui-test.js：訊息附件保存時間調整、輸入框提示、文件頁訊息附件說明與英文單複數（WEB=react 與 WEB=public 共跑）
import { expect } from '@playwright/test';
import { react, test } from './server';
import { ok } from './settings-helpers';

test('file-ttl: 管理員調保存時間、輸入框提示、文件頁訊息附件與英文單複數', async ({ page, server }) => {
  test.slow();
  const PJ = '預設專案';
  const wang = (await ok(server, null, '/api/join', 'POST', { name: '王小美', role: 'PO' })) as {
    token: string;
  };
  const chen = (await ok(server, null, '/api/join', 'POST', { name: '陳大文', role: 'PG' })) as {
    token: string;
    participant: { participantId: string };
  };
  await ok(server, wang.token, `/api/participants/${chen.participant.participantId}/projects`, 'PUT', {
    projects: [PJ],
  });

  const upload = async (tok: string, name: string) => {
    const r = await fetch(
      `${server.url}/api/files?${new URLSearchParams({ name, declared: 'true', project: PJ })}`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${tok}` },
        body: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]),
      },
    );
    expect(r.ok).toBe(true);
    return r.json();
  };
  await upload(chen.token, '舊的截圖-24小時.png');

  const go = async (token: string, urlPath: string, lang: 'zh' | 'en' = 'zh') => {
    await page.addInitScript(
      ({ t, l }) => {
        localStorage.setItem('aigile-switch-token', t);
        localStorage.setItem('aigile-lang', l);
      },
      { t: token, l: lang },
    );
    await page.goto(`${server.url}${urlPath}`);
    if (lang === 'en') {
      await expect.poll(() => page.evaluate(() => document.documentElement.lang)).toBe('en');
    }
  };

  // A/B: 管理員設定改為 6 小時
  await page.setViewportSize({ width: 1280, height: 900 });
  await go(wang.token, '/admin/audit', 'zh');
  await expect(page.locator('#adm-ttl')).toBeAttached({ timeout: 15000 });
  await expect(page.locator('#adm-ttl')).toHaveValue('24');

  await page.locator('.adm-ttl .ui-sel-btn').click();
  if (!react) {
    await page.locator('#ui-sel-menu [data-ui-idx="1"]').click();
    await page.locator('[data-pp="filettl"]').click();
  } else {
    await page.locator('[role="option"][data-value="6"]').first().click();
    await page.locator('.adm-ttl button.btn.primary, .adm-ttl [data-pp="filettl"]').first().click();
  }

  await expect
    .poll(async () => ((await ok(server, wang.token, '/api/file-ttl')) as { hours: number }).hours)
    .toBe(6);
  await expect(page.locator('.adm-store')).toContainText(/6 小時/, { timeout: 8000 });

  // E: 375px 無橫向捲動
  await page.setViewportSize({ width: 375, height: 812 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
    .toBe(true);

  // B/C: 一般成員訊息輸入框提示 & 文件頁「訊息附件」分頁
  await upload(chen.token, '新的截圖-6小時.png');
  await page.setViewportSize({ width: 1280, height: 900 });
  await go(chen.token, '/p/main/messages', 'zh');
  await expect(page.locator('#composer-hint')).toContainText(/上傳的文件於? 6 小時後自動刪除/, {
    timeout: 10000,
  });

  await go(chen.token, '/p/main/files', 'zh');
  const attTab = page.locator('[data-tb-files-tab="att"]:visible, [data-files-tab="att"]:visible').first();
  await expect(attTab).toBeVisible({ timeout: 15000 });
  await attTab.click();
  await expect(page.locator('.files-ttl-note')).toContainText(
    '保存時間由管理員設定，目前上傳 6 小時後自動刪除；設定改了只影響之後上傳的檔，已上傳的照各自顯示的時間刪除。',
    { timeout: 8000 },
  );

  // F: 英文介面單複數（1 hour）
  await ok(server, wang.token, '/api/file-ttl', 'PUT', { hours: 1 });
  await go(chen.token, '/p/main/messages', 'en');
  await expect(page.locator('#composer-hint')).toContainText('uploaded files are deleted after 1 hour', {
    timeout: 10000,
  });

  await go(chen.token, '/p/main/files', 'en');
  const attTabEn = page.locator('[data-tb-files-tab="att"]:visible, [data-files-tab="att"]:visible').first();
  await expect(attTabEn).toBeVisible({ timeout: 15000 });
  await attTabEn.click();
  await expect(page.locator('.files-ttl-note')).toContainText(
    'The admin sets how long attachments are kept. Files uploaded now are deleted automatically after 1 hour.',
    { timeout: 8000 },
  );
});
