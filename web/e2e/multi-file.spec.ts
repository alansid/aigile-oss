// 原 scripts/multi-file-ui-test.js：群組多圖上傳（最多 4 張／超過 2 MB 標紅）、三圖排版、全螢幕檢視／刪單張、375 與英文介面（WEB=react 與 WEB=public 共跑）
import { expect } from '@playwright/test';
import { react, test } from './server';
import { ok } from './settings-helpers';

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XbSgAAAAASUVORK5CYII=',
  'base64',
);

function makePng(name: string, extraBytes = 0) {
  return {
    name,
    mimeType: 'image/png',
    buffer: extraBytes > 0 ? Buffer.concat([PNG_1X1, Buffer.alloc(extraBytes)]) : PNG_1X1,
  };
}

test('multi-file: 多圖附件預覽、超限驗證、三圖格與全螢幕刪單張', async ({ page, server }) => {
  test.slow();
  const PJ = '預設專案';
  const lin = (await ok(server, null, '/api/join', 'POST', { name: '林志明', role: 'PO' })) as {
    token: string;
  };
  const chen = (await ok(server, null, '/api/join', 'POST', { name: '陳大文', role: 'PG' })) as {
    token: string;
    participant: { participantId: string };
  };
  await ok(server, lin.token, `/api/participants/${chen.participant.participantId}/projects`, 'PUT', {
    projects: [PJ],
  });
  await ok(server, lin.token, '/api/messages', 'POST', {
    project: PJ,
    requestId: 'mfu_0',
    text: '搜尋框打「台北」會吃字，大家看一下。',
    audience: 'all',
  });

  const open = async (w: number, h = 900, lang: 'zh' | 'en' = 'zh') => {
    await page.setViewportSize({ width: w, height: h });
    await page.addInitScript(
      ({ t, l }) => {
        localStorage.setItem('aigile-switch-token', t);
        localStorage.setItem('aigile-lang', l);
      },
      { t: lin.token, l: lang },
    );
    await page.goto(`${server.url}/p/main/messages`);
    await expect(page.locator('#messages .msg').first()).toBeVisible({ timeout: 15000 });
  };

  // A/B/C: 選 3 張圖 + 第 4 張超過 2 MB 標紅 + 第 5 張限制 4 張
  const pickFiles = async (
    files: Array<ReturnType<typeof makePng>>,
    trigger = '.composer [data-att-pick]',
  ) => {
    if (!react) {
      await page.locator('#file-input').setInputFiles(files);
      return;
    }
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.locator(trigger).first().click(),
    ]);
    await chooser.setFiles(files);
  };

  await open(1280);
  await pickFiles([makePng('1-搜尋結果.png'), makePng('2-搜尋框.png'), makePng('3-錯誤訊息.png')]);
  await expect(page.locator('.composer .up-cell')).toHaveCount(3, { timeout: 8000 });
  await expect(page.locator('.composer .att-count')).toHaveText(/3/);
  await expect(page.locator('#send')).toBeEnabled();

  await page.locator('#input').fill('@陳大文 搜尋框打「台北」還是會吃字');
  await pickFiles([makePng('4-設定頁-儲存後.png', Math.ceil(2.2 * 1048576))], '.composer .up-add');
  await expect(page.locator('.composer .up-cell')).toHaveCount(4, { timeout: 8000 });
  await expect(page.locator('.composer .up-cell.bad .up-bad')).toHaveText('超過 2 MB，不會上傳');

  await pickFiles([makePng('5-報表.png')]);
  await expect(page.locator('.composer .up-limit')).toContainText('最多 4 張', { timeout: 5000 });
  await expect(page.locator('.composer .up-cell')).toHaveCount(4);

  // A/E: 點縮圖放大與 Esc 關閉
  await page.locator('[data-up-view="1"]').click();
  await expect(page.locator('.viewer .vw-img')).toBeVisible({ timeout: 5000 });
  await expect(page.locator('.viewer .vw-title')).toContainText('2 / 4 · 2-搜尋框.png');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.viewer .vw-title')).toContainText('3 / 4 · 3-錯誤訊息.png');
  await page.keyboard.press('Escape');
  await expect(page.locator('.viewer')).toHaveCount(0);

  // 移除第 4 張超過 2 MB 後送出 3 張
  await page.locator('[data-up-rm="3"]').click();
  await expect(page.locator('.composer .up-cell')).toHaveCount(3);
  await page.locator('#send').click();
  await expect(page.locator('.composer .up-cell')).toHaveCount(0, { timeout: 15000 });

  if (react) {
    await expect(page.locator('#messages')).toContainText('1-搜尋結果.png', { timeout: 15000 });
    await expect(page.locator('#messages')).toContainText('2-搜尋框.png');
    await expect(page.locator('#messages')).toContainText('3-錯誤訊息.png');
  } else {
    const msg = page
      .locator('#messages article.msg')
      .filter({ has: page.locator('.fgrid.fg-3') })
      .last();
    await expect(msg).toBeVisible({ timeout: 15000 });
    await expect(msg.locator('.fg-foot')).toHaveText('🖼 3 張截圖 · 全部下載');
    const mid = (await msg.getAttribute('id'))!.replace('msg-', '');

    // E/G: 全螢幕檢視與刪除單張
    await msg.locator('[data-fg-open][data-i="1"]').click();
    await expect(page.locator('.viewer .vw-img')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('.viewer .vw-title')).toContainText('2 / 3 · 2-搜尋框.png · 林志明');
    await page.keyboard.press('Escape');
    await expect(page.locator('.viewer')).toHaveCount(0);

    await msg.locator('[data-fg-open][data-i="2"]').click();
    await expect(page.locator('.viewer [data-vw="del"]')).toHaveText('刪除這張');
    await page.locator('.viewer [data-vw="del"]').click();
    await expect(page.locator('.confirm-root .confirm-msg')).toHaveText(
      '只刪這一張，不能復原；同一則的其他 2 張會留著。',
    );
    await page.locator('.confirm-root [data-ok]').click();
    await expect(page.locator('.viewer')).toHaveCount(0, { timeout: 8000 });

    const after = (await ok(server, lin.token, `/api/messages/${mid}`)) as {
      files: Array<{ available: boolean }>;
    };
    expect(after.files.map(f => f.available)).toEqual([true, true, false]);
  }

  // F: 手機 375 無橫向捲動
  await open(375, 800);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
    .toBe(true);

  // H: 英文介面
  await open(1280, 900, 'en');
  await expect(page.locator(react ? '.composer [data-att-pick]' : '#file-input').first()).toBeAttached({
    timeout: 10000,
  });
  await pickFiles([makePng('1-搜尋結果.png'), makePng('2-設定頁-儲存後.png', Math.ceil(2.2 * 1048576))]);
  await expect(page.locator('.composer .up-cell')).toHaveCount(2, { timeout: 8000 });
  await expect(page.locator('.composer .up-cell.bad .up-bad')).toHaveText("Over 2 MB; won't be uploaded");
  await expect(page.locator('#send')).toHaveText('Send');
});
