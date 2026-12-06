// 訊息列表、輸入框、回覆、刪除、[需確認] 快捷列與私訊畫面測試（舊版 public/ 與新版 dist/ 共跑）
import fs from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { admin, passwordLogin, react, test, type Server } from './server';

async function apiGet(server: Server, path: string, token: string) {
  const res = await fetch(`${server.url}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return res.json();
}

async function loginAndGo(page: Page, server: Server, path: string, lang = 'zh') {
  const token = await server.createAdmin();
  await page.addInitScript(l => localStorage.setItem('aigile-lang', l), lang);
  await page.goto(server.url);
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  await page.goto(`${server.url}${path}`);
  return token;
}

test('訊息頁送出訊息、回覆與刪除（實寫伺服器）', async ({ page, server }) => {
  const token = await loginAndGo(page, server, `/p/${encodeURIComponent('預設專案')}/messages`);
  await expect(page.locator('#app')).toBeVisible();

  const text = `E2E 訊息驗證 ${Date.now()}`;
  const input = page.locator('.composer textarea');
  const sendBtn = page.locator('.composer').getByRole('button', { name: /送出|Send/ });
  await input.fill(text);
  await sendBtn.click();
  await expect(page.locator('#messages')).toContainText(text);

  await expect
    .poll(async () => {
      const res = (await apiGet(server, '/api/messages?limit=20', token)) as {
        items: { text?: string }[];
      };
      return res.items.some(m => m.text?.includes(text));
    })
    .toBe(true);

  if (react) {
    const row = page.locator('[data-testid="msg-item"]', { hasText: text }).first();
    await row.getByRole('button', { name: '回覆' }).click();
    await expect(page.locator('.reply-bar')).toBeVisible();
    await input.fill('E2E 回覆內容');
    await sendBtn.click();
    await expect(page.locator('#messages')).toContainText('E2E 回覆內容');

    await row.getByRole('button', { name: '刪除' }).click();
    await page.locator('.confirm-root, .modal').getByRole('button', { name: '刪除' }).last().click();
    await expect(page.locator('#messages')).toContainText('這則訊息已刪除');
  }
});

test('訊息頁英文介面正常載入', async ({ page, server }) => {
  await loginAndGo(page, server, `/p/${encodeURIComponent('預設專案')}/messages`, 'en');
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('.composer textarea')).toBeVisible();
});

test('私訊 AI 面板開啟與送出私訊（實寫伺服器）', async ({ page, server }) => {
  const token = await server.createAdmin();
  await fetch(`${server.url}/api/projects/${encodeURIComponent('預設專案')}/dm`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ on: true }),
  });
  await server.post(
    '/api/my-ais',
    {
      projects: ['預設專案'],
      roleKey: 'PG',
      role: '程式開發',
      name: '私訊助手',
      duties: 'x',
      style: 'x',
      autonomy: 'x',
      mustConfirm: 'x',
      handoff: 'x',
    },
    token,
  );
  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'zh'));
  await page.goto(server.url);
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  await page.goto(`${server.url}/p/${encodeURIComponent('預設專案')}/messages`);

  await page.locator('[data-dm-toggle]').first().click();
  await expect(page.locator('#dm-panel')).toBeVisible();
  await page.locator('[data-dm-open]').first().click();
  await expect(page.locator('#dm-input')).toBeVisible();

  const dmText = `E2E 私訊測試 ${Date.now()}`;
  await page.locator('#dm-input').fill(dmText);
  await page.locator('#dm-send').click();
  await expect(page.locator('#dm-list')).toContainText(dmText);
});

test.describe('訊息並排截圖', () => {
  const out = process.env.SHOTS;
  test.skip(!out, '只在要出比對截圖時跑');
  test.use({ viewport: { width: 1280, height: 800 } });
  for (const lang of ['zh', 'en']) {
    test(`訊息頁 ${lang}`, async ({ page, server }) => {
      await loginAndGo(page, server, `/p/${encodeURIComponent('預設專案')}/messages`, lang);
      await page.waitForTimeout(800);
      fs.mkdirSync(out!, { recursive: true });
      await page.screenshot({ path: `${out}/messages-${lang}-${react ? 'react' : 'old'}.png` });
    });
  }
});
