// 設定乙（團隊頁、成員與角色）畫面測試（舊版 public/ 與新版 dist/ 共跑）
import fs from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { admin, passwordLogin, react, test, type Server } from './server';

async function loginAndGo(page: Page, server: Server, path: string, lang = 'zh') {
  const token = await server.createAdmin();
  await server.post(
    '/api/my-ais',
    {
      projects: ['預設專案'],
      roleKey: 'PG',
      role: '程式開發',
      name: '示範助手',
      duties: 'x',
      style: 'x',
      autonomy: 'x',
      mustConfirm: 'x',
      handoff: 'x',
    },
    token,
  );
  await page.addInitScript(l => localStorage.setItem('aigile-lang', l), lang);
  await page.goto(server.url);
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  await page.goto(`${server.url}${path}`);
}

test('團隊頁載入與顯示成員清單', async ({ page, server }) => {
  await loginAndGo(page, server, `/p/${encodeURIComponent('預設專案')}/team`);
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('body')).toContainText(/在用的成員|Active members/);
  await expect(page.locator('body')).toContainText('示範助手');
});

test('團隊頁英文介面正常載入', async ({ page, server }) => {
  await loginAndGo(page, server, `/p/${encodeURIComponent('預設專案')}/team`, 'en');
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('body')).toContainText('Active members');
});

test('專案設定成員與角色分頁載入、編輯與寫入伺服器', async ({ page, server }) => {
  const token = await server.createAdmin();
  await page.addInitScript(l => localStorage.setItem('aigile-lang', l), 'zh');
  await page.goto(server.url);
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  await page.goto(`${server.url}/p/${encodeURIComponent('預設專案')}/settings/roles`);
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('body')).toContainText(admin.name);

  if (react) {
    await page.getByRole('button', { name: '編輯' }).first().click();
    await page.locator('textarea').first().fill('E2E 角色職責');
    await page.getByRole('button', { name: '儲存' }).click();
    await expect
      .poll(async () => {
        const r = await fetch(`${server.url}/api/projects/${encodeURIComponent('預設專案')}/member-intros`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const res = (await r.json()) as { members: { responsibility?: string }[] };
        return res.members.some(m => m.responsibility === 'E2E 角色職責');
      })
      .toBe(true);
  }
});

test.describe('設定乙並排截圖', () => {
  const out = process.env.SHOTS;
  test.skip(!out, '只在要出比對截圖時跑');
  test.use({ viewport: { width: 1280, height: 800 } });
  for (const lang of ['zh', 'en']) {
    test(`團隊頁 ${lang}`, async ({ page, server }) => {
      await loginAndGo(page, server, `/p/${encodeURIComponent('預設專案')}/team`, lang);
      await page.waitForTimeout(800);
      fs.mkdirSync(out!, { recursive: true });
      await page.screenshot({ path: `${out}/team-${lang}-${react ? 'react' : 'old'}.png` });
    });
  }
});
