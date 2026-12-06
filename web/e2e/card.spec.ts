// 卡片抽屜、編輯、決策與英文介面畫面測試（舊版 public/ 與新版 dist/ 共跑）
import fs from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { admin, passwordLogin, react, test, type Server } from './server';

async function setupWithCard(page: Page, server: Server, cardBody: Record<string, unknown>, lang = 'zh') {
  const token = await server.createAdmin();
  const card = (await server.post(
    '/api/cards',
    {
      project: '預設專案',
      title: '測試卡片',
      type: '工作',
      reason: '測試原因',
      requestId: `req_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      ...cardBody,
    },
    token,
  )) as { cardId: string };
  await page.addInitScript(l => localStorage.setItem('aigile-lang', l), lang);
  await page.goto(server.url);
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  await page.goto(
    `${server.url}/p/${encodeURIComponent('預設專案')}/work#card/${encodeURIComponent(card.cardId)}`,
  );
  return { token, cardId: card.cardId };
}

test('透過網址開啟卡片抽屜、編輯標題並儲存', async ({ page, server }) => {
  const { cardId } = await setupWithCard(page, server, {
    title: '抽屜編輯測試',
    reason: '初始原因說明',
    criteria: '完成條件一',
  });
  const drawer = page.locator('#card-drawer');
  await expect(drawer).toBeVisible();
  await expect(drawer.locator('#drawer-title')).toContainText('抽屜編輯測試');
  await expect(drawer).toContainText(cardId);

  await drawer.locator('.drawer-edit').click();
  const editForm = drawer.locator('#card-edit');
  await expect(editForm).toBeVisible();
  await editForm.locator('input[name="title"]').fill('抽屜編輯後的新標題');
  await editForm.locator('button[type="submit"]').click();

  await expect(drawer.locator('#drawer-title')).toContainText('抽屜編輯後的新標題');
  await page.reload();
  await expect(page.locator('#card-drawer #drawer-title')).toContainText('抽屜編輯後的新標題');
});

test('決策卡可透過行內回答元件記錄決定', async ({ page, server }) => {
  await setupWithCard(page, server, {
    title: '是否改用 React',
    type: '決策',
    question: '前端要改用 React 嗎？',
    recommendation: '方案 A',
    options: ['方案 A', '方案 B'],
  });
  const drawer = page.locator('#card-drawer');
  await expect(drawer.locator('.ddecision')).toBeVisible();
  await expect(drawer).toContainText('前端要改用 React 嗎？');

  const optBtn = drawer.locator('.ddecision button', { hasText: '方案 A' }).first();
  await expect(optBtn).toBeVisible();
  await optBtn.click();
  await expect(drawer.locator('.dresult')).toContainText('方案 A');
});

test('決策卡可先擱著再恢復', async ({ page, server }) => {
  await setupWithCard(page, server, {
    title: '是否暫緩測試',
    type: '決策',
    question: '要先擱著嗎？',
    options: ['同意'],
  });
  const drawer = page.locator('#card-drawer');
  await expect(drawer.locator('.ddecision')).toBeVisible();
  await drawer.locator('.ddecision button', { hasText: '先擱著' }).click();
  await expect(drawer.locator('.dresult')).toContainText('暫緩中');
  await drawer.locator('.ddecision button', { hasText: '恢復' }).click();
  await expect(drawer.locator('.ddecision button', { hasText: '先擱著' })).toBeVisible();
});

test('卡片抽屜行內回覆可送出訊息', async ({ page, server }) => {
  await setupWithCard(page, server, {
    title: '抽屜行內回覆測試',
    reason: '測試留言送出',
  });
  const drawer = page.locator('#card-drawer');
  await expect(drawer.locator('.dcompose')).toBeVisible();
  const expandBtn = drawer.locator('.dcompose button', { hasText: /寫回覆/ }).first();
  if (await expandBtn.isVisible().catch(() => false)) {
    await expandBtn.click();
  }
  const ta = drawer.locator('.dcompose textarea').first();
  await expect(ta).toBeVisible();
  await ta.fill('抽屜測試留言內容');
  await drawer.locator('.dcompose button', { hasText: /送出/ }).first().click();
  await expect(ta).toHaveValue('');
});

test('人的紀錄顯示鎖頭說明，1280 與 375 無橫向捲動', async ({ page, server }) => {
  await setupWithCard(page, server, {
    title: '私人紀錄卡片',
    type: '人類紀錄',
    reason: '只有人看得到',
  });
  const drawer = page.locator('#card-drawer');
  await expect(drawer).toBeVisible();
  await expect(drawer).toContainText('AI');
  for (const vp of [
    { width: 1280, height: 800 },
    { width: 375, height: 812 },
  ]) {
    await page.setViewportSize(vp);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(overflow).toBe(false);
  }
});

test('送審卡片顯示審查區塊與送審版本', async ({ page, server }) => {
  const token = await server.createAdmin();
  const sha = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
  await server.post(
    '/api/my-ais',
    {
      projects: ['預設專案'],
      roleKey: 'PG',
      role: '程式開發',
      name: '審查助手',
      duties: 'x',
      style: 'x',
      autonomy: 'x',
      mustConfirm: 'x',
      handoff: 'x',
    },
    token,
  );
  const card = (await server.post(
    '/api/cards',
    {
      project: '預設專案',
      title: '審查區塊測試卡',
      type: '工作',
      reason: '測試送審顯示',
      requestId: `req_rv_${Date.now()}`,
    },
    token,
  )) as { cardId: string };
  await server.post(
    `/api/cards/${encodeURIComponent(card.cardId)}/review-request`,
    { version: sha, note: '已完成單元測試', isCode: true },
    token,
  );
  await page.goto(server.url);
  await passwordLogin(page, admin.username, admin.password);
  await expect(page.getByTestId('app')).toBeVisible();
  await page.goto(
    `${server.url}/p/${encodeURIComponent('預設專案')}/work#card/${encodeURIComponent(card.cardId)}`,
  );
  const drawer = page.locator('#card-drawer');
  await expect(drawer).toBeVisible();
  await expect(drawer.locator('[data-rv-card]')).toBeVisible();
  await expect(drawer.locator('[data-rv-card]')).toContainText(sha.slice(0, 7));
});

test('卡片抽屜英文介面正常載入', async ({ page, server }) => {
  await setupWithCard(page, server, { title: 'English Card Check', reason: 'Verify drawer in EN' }, 'en');
  const drawer = page.locator('#card-drawer');
  await expect(drawer).toBeVisible();
  await expect(drawer.locator('#drawer-title')).toContainText('English Card Check');
  await expect(drawer.locator('.drawer-edit')).toContainText('Edit');
});

test('卡片抽屜顯示母子卡與時間統計區塊', async ({ page, server }) => {
  await setupWithCard(page, server, { title: '母子卡與時間測試', reason: '確認區塊載入' });
  const drawer = page.locator('#card-drawer');
  await expect(drawer).toBeVisible();
  await expect(drawer).toContainText(/子卡 0 張|0 sub-cards/);
  await expect(drawer.locator('details.ct-card')).toBeVisible();
});

test.describe('卡片抽屜並排截圖', () => {
  const out = process.env.SHOTS;
  test.skip(!out, '只在要出比對截圖時跑');
  test.use({ viewport: { width: 1280, height: 800 } });
  for (const lang of ['zh', 'en']) {
    test(`卡片抽屜 ${lang}`, async ({ page, server }) => {
      await setupWithCard(
        page,
        server,
        {
          title: '並排截圖範例卡片',
          reason: '比對舊版與 React 版抽屜版面',
          next: '檢查欄位與行內回覆',
          criteria: '1280 不跑版',
        },
        lang,
      );
      const drawer = page.locator('#card-drawer');
      await expect(drawer).toBeVisible();
      await page.waitForTimeout(800);
      fs.mkdirSync(out!, { recursive: true });
      await page.screenshot({ path: `${out}/card-${lang}-${react ? 'react' : 'old'}.png` });
    });
  }
});
