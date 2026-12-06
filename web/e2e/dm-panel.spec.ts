// 私訊面板跟舊版一致：每頁都能開、開合記住、說明與狀態、寫回卡片、頭像提案（舊版 public/ 與新版 dist/ 共跑）
import { expect, type Page } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { react, test, type Server } from './server';

const PJ = encodeURIComponent('預設專案');
// 1×1 透明 PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const panel = (page: Page) => page.locator('#dm-panel');
const toggle = (page: Page) => page.locator('[data-dm-toggle]:visible').first();
const proposeAvatar = async (server: Server, ai: string, note: string) => {
  const res = await fetch(`${server.url}/api/avatar-proposals?for=self&note=${encodeURIComponent(note)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ai}`, 'Content-Type': 'image/png' },
    body: PNG,
  });
  expect(res.status).toBe(201);
};
const myAi = async (server: Server, token: string, aiId: string) =>
  (await call(server, token, '/api/participants')).items.find(
    (p: { participantId: string }) => p.participantId === aiId,
  );

test('私訊面板：沒開放的說明、開合記住、說明列、送出、寫回卡片、窄版', async ({ page, server }) => {
  test.setTimeout(90_000);
  const s = await setup(server);
  const card = await call(server, s.token, '/api/cards', 'POST', {
    requestId: requestId(),
    project: '預設專案',
    title: '私訊要寫回的卡',
  });
  await openApp(page, server, '/p/main/work');

  // 看板頁就能開；專案沒開放先說明，管理員可以直接打開
  await toggle(page).click();
  await expect(panel(page)).toContainText('「預設專案」還沒開放私訊自己的 AI。');
  await panel(page).getByRole('button', { name: '看怎麼打開' }).click();
  await page.getByRole('button', { name: '打開私訊', exact: true }).click();
  await expect(panel(page)).toContainText('只有你和自己的 AI 看得到。');
  expect(
    (await call(server, s.token, '/api/projects')).items.find((p: { id: string }) => p.id === '預設專案').dm
      .on,
  ).toBe(true);

  await panel(page).locator(`[data-dm-open="${s.aiId}"]`).click();
  await expect(panel(page)).toContainText('只有你和它看得到');
  await expect(panel(page)).toContainText('定案的事請寫回卡片，團隊才看得到');
  await expect(page.locator('#dm-status')).toHaveText(/待命，有新私訊會叫醒它|目前離線，上線後會看到/);
  await expect(page.locator('#dm-list')).toContainText('還沒有私訊。有新私訊會叫醒它。');
  await expect(page.locator('#dm-input')).toHaveAttribute('placeholder', '私訊 程式助手…');

  await page.locator('#dm-input').fill('請看一下');
  await page.locator('#dm-input').press('Enter');
  await expect(page.locator('#dm-list .dm-b.me')).toContainText('請看一下');
  await expect(page.locator('#dm-input')).toHaveValue('');
  const dms = async () => (await call(server, s.token, `/api/dm?aiId=${s.aiId}`)).items;
  expect((await dms()).map((d: { text: string }) => d.text)).toEqual(['請看一下']);

  // 重新整理後照樣開在同一段對話；換頁也還在
  await page.reload();
  await expect(page.locator('#dm-list')).toContainText('請看一下');
  await page.goto(`${server.url}/p/main/messages`);
  await expect(page.locator('#dm-list')).toContainText('請看一下');

  // AI 的回覆提到卡片：寫回卡片，字可以先改
  await call(server, s.ai, '/api/dm', 'POST', {
    requestId: requestId(),
    text: `${card.cardId} 可以收尾了`,
  });
  await page.reload();
  const bubble = page.locator('#dm-list .dm-b.ai').last();
  await expect(bubble.locator('.dm-name')).toHaveText('程式助手');
  await expect(bubble).toContainText('可以收尾了');
  await bubble.getByRole('button', { name: `↗ 寫回 ${card.cardId}` }).click();
  await expect(page.locator('#dm-wb-text')).toHaveValue(`${card.cardId} 可以收尾了`);
  await page.locator('#dm-wb-text').fill('改過的結論');
  await page.locator('[data-dm-wb-go]').click();
  await expect(page.locator('#dm-wb-text')).toHaveCount(0);
  await expect(page.getByText(`已寫回 ${card.cardId}`)).toBeVisible();
  const posted = (await call(server, s.token, '/api/messages?limit=20')).items.find(
    (m: { cardId?: string; text: string }) => m.text.includes('改過的結論'),
  );
  expect(posted).toMatchObject({
    text: `[回覆] ${card.cardId}（來自私訊）：改過的結論`,
    project: '預設專案',
  });
  // 訊息掛在那張卡上
  expect((await call(server, s.token, `/api/cards/${card.cardId}`)).messageIds).toContain(posted.messageId);

  // Esc 收起，焦點回到入口；重新整理後保持收起，再打開回到同一段
  await page.locator('#dm-input').focus();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await expect(page.locator('[data-dm-toggle]:visible')).toBeFocused();
  await toggle(page).click();
  await expect(page.locator('#dm-list')).toContainText('請看一下');
  await panel(page).locator('[data-dm-close]').click();
  await page.reload();
  await expect(toggle(page)).toBeVisible();
  await expect(panel(page)).toBeHidden();

  // 舊的私訊網址照樣打開
  await page.goto(`${server.url}/p/main/dm/${s.aiId}`);
  await expect(page.locator('#dm-list')).toContainText('請看一下');

  // 窄版：全螢幕，內容與輸入框不貼著左邊
  await page.setViewportSize({ width: 375, height: 700 });
  await expect(page.locator('#dm-input')).toBeVisible();
  const box = await panel(page).boundingBox();
  expect(box).toMatchObject({ x: 0, y: 0, width: 375 });
  const input = (await page.locator('#dm-input').boundingBox())!;
  expect(input.x).toBeGreaterThanOrEqual(12);
  const send = (await page.locator('#dm-send').boundingBox())!;
  expect(375 - (send.x + send.width)).toBeGreaterThanOrEqual(12);
});

test('頭像提案：未讀、套用與不要都寫進伺服器', async ({ page, server }) => {
  test.setTimeout(90_000);
  const s = await setup(server);
  await call(server, s.token, `/api/projects/${PJ}/dm`, 'PUT', { on: true });
  await proposeAvatar(server, s.ai, '藍色的');
  await openApp(page, server, '/p/main/messages');

  await expect(toggle(page)).toHaveAttribute('aria-label', '私訊，1 則未讀');
  await toggle(page).click();
  const row = panel(page).locator(`[data-dm-open="${s.aiId}"]`);
  await expect(row).toContainText('頭像提案');
  await expect(row.locator('.dm-unread')).toHaveText('1');
  await row.click();
  const card = page.locator('#dm-list .ap-card');
  await expect(card).toContainText('程式助手 自己的頭像提案');
  await expect(card).toContainText('藍色的');
  await expect(card.locator('[data-ap-img].img-on')).toBeVisible();
  await expect(card).toContainText('前有效');
  await expect(toggle(page)).toHaveAttribute('aria-label', '私訊');

  const before = (await myAi(server, s.token, s.aiId)).avatarImg;
  await card.getByRole('button', { name: '套用為頭像' }).click();
  await expect(card).toContainText('✓ 已套用為頭像');
  expect((await myAi(server, s.token, s.aiId)).avatarImg).not.toBe(before);
  const state = async () =>
    (await call(server, s.token, `/api/dm?aiId=${s.aiId}`)).items.map(
      (d: { proposal?: { status: string } }) => d.proposal?.status,
    );
  expect(await state()).toEqual(['applied']);

  await proposeAvatar(server, s.ai, '紅色的');
  await page.reload();
  const second = page.locator('#dm-list .ap-card').last();
  await second.getByRole('button', { name: '不要' }).click();
  await expect(second).toContainText('已略過，圖已刪掉');
  expect(await state()).toEqual(['applied', 'skipped']);

  // 清單的最後一句跟著變
  await panel(page).locator('[data-dm-back]').click();
  await expect(panel(page).locator('.dm-prev')).toContainText('頭像提案（已處理）');
});

test('英文介面的私訊面板', async ({ page, server }) => {
  const s = await setup(server);
  await call(server, s.token, `/api/projects/${PJ}/dm`, 'PUT', { on: true });
  await openApp(page, server, '/p/main/messages', 'en');
  await toggle(page).click();
  await expect(panel(page)).toContainText('Only you and your own AI can see this.');
  await panel(page).locator(`[data-dm-open="${s.aiId}"]`).click();
  await expect(panel(page)).toContainText('Only you and it can see this');
  await expect(panel(page)).toContainText('Write decisions back to the card');
  await expect(page.locator('#dm-list')).toContainText('No DMs yet. A new DM will wake it.');
  await expect(page.locator('#dm-status')).toHaveText(/On standby|Offline now/);
});

test('團隊頁的「私訊」鈕、雲端 AI 處理中、對話開著每 10 秒看新私訊', async ({ page, server }) => {
  test.setTimeout(90_000);
  const s = await setup(server);
  await call(server, s.token, `/api/projects/${PJ}/dm`, 'PUT', { on: true });
  // 假裝它是雲端 AI、正在跑一輪
  await page.route('**/api/participants', async route => {
    const res = await route.fetch();
    const data = await res.json();
    for (const p of data.items) if (p.participantId === s.aiId) p.cloud = { private: false };
    await route.fulfill({ response: res, json: data });
  });
  await page.route('**/api/cloud-ai/busy', route =>
    route.fulfill({ json: { items: [{ participantId: s.aiId, name: '程式助手', tools: 1 }] } }),
  );
  await openApp(page, server, '/p/main/team');

  const row = page.locator(`[data-tm-id="${s.aiId}"]`);
  await row.locator('summary').click();
  await row.locator(`[data-dm-open="${s.aiId}"]`).click();
  // 舊版要先有群組訊息叫醒雲端 AI 才會問忙不忙，這裡只驗新版
  if (react) await expect(page.locator('#dm-status')).toHaveText('在做，下次醒來會先看私訊');
  else await expect(page.locator('#dm-list')).toContainText('還沒有私訊');

  await call(server, s.ai, '/api/dm', 'POST', { requestId: requestId(), text: '我晚點回報' });
  await expect(page.locator('#dm-list')).toContainText('我晚點回報', { timeout: 15_000 });
});
