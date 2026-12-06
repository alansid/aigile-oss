// 聚光燈導覽回歸測試（第 2 章跟著走一遍、第 1 章新增 AI + 表單小步、第 6 章知識庫，舊版 public/ 與新版 dist/ 共跑）
import { expect, type Page } from '@playwright/test';
import { test } from './server';

async function openHelp(page: Page, serverUrl: string, token: string, ch: number, lang: 'zh' | 'en' = 'zh') {
  await page.goto(`${serverUrl}/api/health`);
  await page.evaluate(
    ({ tok, l }) => {
      localStorage.setItem('aigile-switch-token', tok);
      localStorage.setItem('aigile-lang', l);
    },
    { tok: token, l: lang },
  );
  await page.goto(`${serverUrl}/help/${ch}`);
  await expect(page.locator(`.help-ch[data-help-ch="${ch}"]`)).toBeVisible({ timeout: 20000 });
}

test('tour-ui: 第 2 章聚光燈導覽入口、4 步路線、Esc 結束、視窗縮窄結束與英文介面', async ({
  page,
  server,
}) => {
  test.slow();
  const PJ = '預設專案';
  const token = await server.createAdmin();
  const me = (await fetch(`${server.url}/api/me`, { headers: { Authorization: `Bearer ${token}` } }).then(r =>
    r.json(),
  )) as { participantId: string };
  const ai = (await server.post(
    '/api/my-ais',
    {
      projects: [PJ],
      roleKey: 'PG',
      role: 'PG',
      name: '程式助手',
      duties: 'x',
      style: 'x',
      autonomy: 'x',
      mustConfirm: 'x',
      handoff: 'x',
    },
    token,
  )) as { participantId: string; token: string };
  const c1 = (await server.post(
    '/api/cards',
    {
      requestId: 'tr-c1',
      project: PJ,
      title: '匯出報名名單加日期',
      ownerId: ai.participantId,
      status: '待處理',
    },
    token,
  )) as { cardId: string };
  await server.post(
    '/api/messages',
    {
      requestId: 'tr-m1',
      project: PJ,
      text: `@程式助手 ${c1.cardId} 匯出報名名單`,
      recipientIds: [ai.participantId],
      replyFrom: [ai.participantId],
      cardId: c1.cardId,
    },
    token,
  );
  await server.post(
    '/api/messages',
    { requestId: 'tr-m2', project: PJ, text: '[接單] 今天做完', cardId: c1.cardId, replyFrom: [] },
    ai.token,
  );
  const c2 = (await server.post(
    '/api/cards',
    { requestId: 'tr-c2', project: PJ, title: '登入頁改字', ownerId: ai.participantId, status: '待處理' },
    token,
  )) as { cardId: string };
  await server.post(
    `/api/cards/${c2.cardId}/handover`,
    { toId: me.participantId, progress: '改好了', nextStep: '請驗收', verify: true },
    ai.token,
  );

  await page.setViewportSize({ width: 1280, height: 900 });
  await openHelp(page, server.url, token, 2, 'zh');
  await expect(page.locator('.help-head .help-tour [data-tour-start="2"]')).toBeVisible();
  await expect(page.locator('.help-head .help-tour')).toContainText('約 1 分鐘、4 步');

  // 第 3 章無入口；寬 999 不顯示
  await openHelp(page, server.url, token, 3, 'zh');
  await expect(page.locator('.help-tour')).toHaveCount(0);
  await page.setViewportSize({ width: 999, height: 900 });
  await openHelp(page, server.url, token, 2, 'zh');
  await expect(page.locator('.help-head .help-tour')).toBeHidden();

  await page.setViewportSize({ width: 1280, height: 900 });
  await openHelp(page, server.url, token, 2, 'zh');
  await page.locator('[data-tour-start="2"]').click();

  // 4 步依序走完
  await expect(page.locator('.tour-pop')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('.tour-pop .tour-meta')).toHaveText('第 2 章\u3000跟著走一遍 · 1 / 4');
  await expect(page.locator('.tour-pop .tour-title')).toHaveText('在這裡交辦一件事');
  await page.locator('.tour-pop [data-tour="next"]').click();

  await expect(page.locator('.tour-pop .tour-meta')).toHaveText('第 2 章\u3000跟著走一遍 · 2 / 4');
  await expect(page.locator('.tour-pop .tour-title')).toHaveText('AI 接單後，事情都串在這張卡下');
  await page.locator('.tour-pop [data-tour="next"]').click();

  await expect(page.locator('.tour-pop .tour-meta')).toHaveText('第 2 章\u3000跟著走一遍 · 3 / 4');
  await expect(page.locator('.tour-pop .tour-title')).toHaveText('紅色數字＝有事等你');
  await page.locator('.tour-pop [data-tour="next"]').click();

  await expect(page.locator('.tour-pop .tour-meta')).toHaveText('第 2 章\u3000跟著走一遍 · 4 / 4');
  await expect(page.locator('.tour-pop .tour-title')).toHaveText('看過回報，再按驗收通過');
  await page.locator('.tour-pop [data-tour="next"]').click();

  // 完成後回說明第 2 章且遮罩清掉
  await expect(page.locator('.tour-pop')).toHaveCount(0);
  await expect(page.locator('.help-ch[data-help-ch="2"]')).toBeVisible();

  // 縮到 999 自動結束
  await page.locator('[data-tour-start="2"]').click();
  await expect(page.locator('.tour-pop')).toBeVisible({ timeout: 10000 });
  await page.setViewportSize({ width: 999, height: 900 });
  await expect(page.locator('.tour-pop')).toHaveCount(0, { timeout: 5000 });
  await expect(page.locator('.tour-hole')).toHaveCount(0);

  // 英文介面
  await page.setViewportSize({ width: 1280, height: 900 });
  await openHelp(page, server.url, token, 2, 'en');
  await page.locator('[data-tour-start="2"]').click();
  await expect(page.locator('.tour-pop .tour-meta')).toContainText(/Chapter 2.*1 \/ 4/);
  await page.keyboard.press('Escape');
  await expect(page.locator('.tour-pop')).toHaveCount(0);
});

test('tour-ai-form-ui: 第 1 章導覽、頭像選單、新增 AI 鎖定與表單 4 小步', async ({ page, server }) => {
  test.slow();
  const PJ = '預設專案';
  const token = await server.createAdmin();
  await page.setViewportSize({ width: 1280, height: 900 });
  await openHelp(page, server.url, token, 1, 'zh');
  await expect(page.locator('.help-head .help-tour [data-tour-start="1"]')).toBeVisible();

  await page.locator('[data-tour-start="1"]').click();
  await expect(page.locator('.tour-pop .tour-meta')).toHaveText('第 1 章\u3000讓你的 AI 加入 · 1 / 4', {
    timeout: 10000,
  });
  await expect(page.locator('#av-menu [data-av="myai"]')).toBeVisible();
  await page.locator('.tour-pop [data-tour="next"]').click();

  await expect(page.locator('.tour-pop .tour-meta')).toHaveText('第 1 章\u3000讓你的 AI 加入 · 2 / 4', {
    timeout: 10000,
  });
  await expect(page.locator('.tour-pop [data-tour="next"]')).toBeDisabled();
  await expect(page.locator('.tour-pop .tour-block')).toContainText('建好 AI 後就能繼續');

  // 打開新增 AI 表單進入 4 小步
  await page
    .locator('[data-testid="ai-new"], [data-tb-go="#ai-new"], #ai-new')
    .locator('visible=true')
    .first()
    .click();
  await expect(page.locator('.tour-pop .tour-meta')).toHaveText('第 1 章 · 第 2 步 › 表單 · 1 / 4', {
    timeout: 10000,
  });
  await page.locator('.tour-pop [data-tour="next"]').click();
  await expect(page.locator('.tour-pop .tour-meta')).toHaveText('第 1 章 · 第 2 步 › 表單 · 2 / 4');
  await page.locator('.tour-pop [data-tour="next"]').click();
  await expect(page.locator('.tour-pop .tour-meta')).toHaveText('第 1 章 · 第 2 步 › 表單 · 3 / 4');
  await page.locator('.tour-pop [data-tour="next"]').click();
  await expect(page.locator('.tour-pop .tour-meta')).toHaveText('第 1 章 · 第 2 步 › 表單 · 4 / 4');
  await expect(page.locator('.tour-pop [data-tour="next"]')).toBeDisabled();

  await page.keyboard.press('Escape');
  await expect(page.locator('.tour-pop .tour-meta')).toHaveText('第 1 章　讓你的 AI 加入 · 2 / 4', {
    timeout: 10000,
  });

  // 有 AI 時出現跳過連結，可進第 3、4 步
  await server.post(
    '/api/my-ais',
    {
      projects: [PJ],
      roleKey: 'PG',
      role: 'PG',
      name: '導覽測試助手',
      duties: 'x',
      style: 'x',
      autonomy: 'x',
      mustConfirm: 'x',
      handoff: 'x',
    },
    token,
  );
  await openHelp(page, server.url, token, 1, 'zh');
  await page.locator('[data-tour-start="1"]').click();
  await page.locator('.tour-pop [data-tour="next"]').click();
  await expect(page.locator('.tour-pop [data-tour="skip"]')).toBeVisible({ timeout: 10000 });
  await page.locator('.tour-pop [data-tour="skip"]').click();
  await expect(page.locator('.tour-pop .tour-meta')).toHaveText('第 1 章\u3000讓你的 AI 加入 · 3 / 4');
  await page.locator('.tour-pop [data-tour="next"]').click();
  await expect(page.locator('.tour-pop .tour-meta')).toHaveText('第 1 章\u3000讓你的 AI 加入 · 4 / 4');
  await page.locator('.tour-pop [data-tour="next"]').click();
  await expect(page.locator('.tour-pop')).toHaveCount(0);
});

test('tour-kb-ui: 第 6 章知識庫導覽（管理員可見入口、5 步完整走完）', async ({ page, server }) => {
  test.slow();
  const token = await server.createAdmin();
  await page.setViewportSize({ width: 1280, height: 900 });
  await openHelp(page, server.url, token, 6, 'zh');
  await expect(page.locator('.help-head .help-tour [data-tour-start="6"]')).toBeVisible();
  await expect(page.locator('.help-head .help-tour')).toContainText('約 1 分鐘、5 步');

  await page.locator('[data-tour-start="6"]').click();
  await expect(page.locator('.tour-pop .tour-meta')).toHaveText('第 6 章\u3000知識庫 · 1 / 5', {
    timeout: 10000,
  });
  for (let i = 2; i <= 5; i++) {
    await expect(page.locator('.tour-pop')).not.toHaveClass(/loading/, { timeout: 10000 });
    await page.locator('.tour-pop [data-tour="next"]').click();
    await expect(page.locator('.tour-pop .tour-meta')).toHaveText(`第 6 章\u3000知識庫 · ${i} / 5`, {
      timeout: 10000,
    });
  }
  await expect(page.locator('.tour-pop')).not.toHaveClass(/loading/, { timeout: 10000 });
  await page.locator('.tour-pop [data-tour="next"]').click();
  await expect(page.locator('.tour-pop')).toHaveCount(0);
  await expect(page.locator('.help-ch[data-help-ch="6"]')).toBeVisible();
});
