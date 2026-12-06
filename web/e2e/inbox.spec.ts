// 要你處理（舊版 public/ 與新版 dist/ 共跑）；寫入一律問伺服器核對
import { expect } from '@playwright/test';
import { call, openApp, requestId, reviewCard, setup } from './board-helpers';
import { test, type Server } from './server';

const PROJECT = '預設專案';

async function handedOver(server: Server, s: Awaited<ReturnType<typeof setup>>, title: string) {
  const card = await call(server, s.ai, '/api/cards', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    title,
    ownerId: s.aiId,
    status: '進行中',
  });
  await call(server, s.ai, `/api/cards/${card.cardId}/handover`, 'POST', {
    toId: s.meId,
    progress: '已實作',
    nextStep: '請驗收',
  });
  return card;
}

test('驗收通過、批次通過、退回要寫原因', async ({ page, server }) => {
  const s = await setup(server, [PROJECT, '第二專案']);
  const cards = [];
  for (let i = 1; i <= 4; i++)
    cards.push(
      i === 2
        ? await handedOver(server, s, `等驗收 ${i}`) // 退回要有交接過來的 AI
        : await reviewCard(server, s, PROJECT, `等驗收 ${i}`),
    );
  await reviewCard(server, s, '第二專案', '另一個專案的驗收');
  const status = async (i: number) => (await call(server, s.token, `/api/cards/${cards[i].cardId}`)).status;

  await openApp(page, server);
  await page.locator('[data-hub-choice="tab"][data-value="needs"]').click();
  await page.locator(`[data-accept-project="${PROJECT}"]`).click();
  const rows = page.locator('#page-work [data-ver-row]');
  await expect(rows).toHaveCount(4);

  await page.locator(`[data-ver-ok="${cards[0].cardId}"]`).click();
  await expect(rows).toHaveCount(3);
  expect(await status(0)).toBe('已完成');
  await expect(page).toHaveTitle(/^\(4\) /);

  await page.locator(`[data-ver-no="${cards[1].cardId}"]`).click();
  await page.locator('[data-rj="1"]').click();
  await expect(page.locator('#rj-err')).toContainText('請寫退回原因');
  await page.locator('#rj-input').fill('標題打錯，請修');
  await page.locator('[data-rj="1"]').click();
  await expect(page.locator('#rj-input')).toHaveCount(0);
  await expect(rows).toHaveCount(2);
  const returned = await call(server, s.token, `/api/cards/${cards[1].cardId}`);
  expect(returned.status).toBe('進行中');
  expect(returned.owner.participantId).toBe(s.aiId);

  await page.locator('[data-ver-all]').or(page.locator('.ver-batch input[type="checkbox"]')).first().check();
  await page.locator('[data-ver-batch]').click();
  await page.locator('.confirm-root button', { hasText: '驗收通過 2' }).click();
  await expect(rows).toHaveCount(0);
  expect(await status(2)).toBe('已完成');
  expect(await status(3)).toBe('已完成');
});

test('要你回覆：收合預覽、展開、不用回', async ({ page, server }) => {
  test.skip(process.env.WEB !== 'react', '舊版沒有這個畫面');
  const s = await setup(server);
  const long = [
    '[完成] 做完了，請看',
    ...Array.from({ length: 8 }, (_, i) => `${i + 1}. 第 ${i + 1} 點說明，這一行寫得比較長一點`),
    'END-MARK',
  ].join('\n');
  await call(server, s.ai, '/api/messages', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    text: long,
    recipientIds: [s.meId],
    replyFrom: [s.meId],
  });
  await page.setViewportSize({ width: 700, height: 800 });
  await openApp(page, server, `/p/main/inbox`);
  const preview = page.locator('[data-ask-pv]');
  await expect(preview).toHaveAttribute('aria-expanded', 'false');
  // 收合只露 2 行，尾端有「展開」
  const lines = () =>
    preview
      .locator('.ask-pv-t')
      .evaluate(el => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight));
  expect(await lines()).toBeLessThanOrEqual(2.1);
  await expect(preview.locator('.ask-more')).toBeVisible();
  await preview.click();
  await expect(preview).toHaveAttribute('aria-expanded', 'true');
  await expect(preview).toContainText('END-MARK');
  expect(await lines()).toBeGreaterThan(4);
  await preview.click();
  await expect(preview).toHaveAttribute('aria-expanded', 'false');

  await page.locator('.ask-row-item [data-note-ack]').click();
  await expect(page.locator('.ask-row-item')).toHaveCount(0);
  await expect
    .poll(async () => (await call(server, s.token, '/api/notifications?status=pending')).items.length)
    .toBe(0);
});

test('[需確認] 直接回覆、已處理；決策卡直接決定', async ({ page, server }) => {
  const s = await setup(server);
  const ask = async (text: string) =>
    (
      await call(server, s.ai, '/api/messages', 'POST', {
        requestId: requestId(),
        project: PROJECT,
        text,
        recipientIds: [s.meId],
      })
    ).messageId as string;
  const first = await ask('[需確認] 要用哪個顏色？');
  const second = await ask('[需確認] 要不要週五上線？');
  const decision = await call(server, s.ai, '/api/cards', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    type: '決策',
    title: '要不要上線',
    question: '這版要現在上線嗎？',
    options: ['上線', '先不要'],
    deciderId: s.meId,
  });
  await openApp(page, server, `/p/main/inbox`);

  const row = page.locator(`[data-conf-row="${first}"]`);
  await row.locator('textarea').fill('用藍色');
  await row.locator('textarea').press('Enter');
  await expect(row).toHaveCount(0);
  const messages = async () => (await call(server, s.token, '/api/messages?limit=50')).items;
  // 舊版的快速回覆框會寫成「同意照辦。…」，這裡只核對回覆內容有送到
  await expect
    .poll(async () => (await messages()).some((m: { text: string }) => /^\[回覆\] .*用藍色/.test(m.text)))
    .toBe(true);

  await page.locator(`[data-todo-resolve="${second}"]`).click();
  await expect(page.locator(`[data-conf-row="${second}"]`)).toHaveCount(0);
  await expect
    .poll(async () => !!(await call(server, s.token, `/api/messages/${second}`)).resolution)
    .toBe(true);

  const dcard = page.locator(`[data-dcard="${decision.cardId}"]`);
  await dcard
    .getByRole('button', { name: /上線」/ })
    .first()
    .click();
  await expect(dcard).toHaveCount(0);
  expect((await call(server, s.token, `/api/cards/${decision.cardId}`)).decision.result).toBe('上線');
});

test('AI 建議採用與略過；私訊標已讀', async ({ page, server }) => {
  const s = await setup(server);
  const suggest = async (title: string) =>
    (
      await call(server, s.ai, '/api/suggestions', 'POST', {
        requestId: requestId(),
        project: PROJECT,
        kind: 'create',
        title,
        ownerId: s.meId,
        why: '缺這張',
      })
    ).suggestionId as string;
  const a = await suggest('建議甲');
  const b = await suggest('建議乙');
  await call(server, s.token, `/api/projects/${encodeURIComponent(PROJECT)}/dm`, 'PUT', { on: true });
  await call(server, s.ai, '/api/dm', 'POST', { requestId: requestId(), text: '私下跟你說一聲' });
  await openApp(page, server, `/p/main/inbox`);

  await page.locator(`[data-sugg-apply="${a}"]`).click();
  await expect(page.locator(`[data-sugg-row="${a}"]`)).toHaveCount(0);
  await page.locator(`[data-sugg-skip="${b}"]`).click();
  await expect(page.locator(`[data-sugg-row="${b}"]`)).toHaveCount(0);
  const titles = (await call(server, s.token, '/api/cards?limit=50')).items.map(
    (c: { title: string }) => c.title,
  );
  expect(titles).toContain('建議甲');
  expect(titles).not.toContain('建議乙');

  await page.locator('.dm-note [data-dm-read]').click();
  await expect(page.locator('.dm-note')).toHaveCount(0);
  await expect
    .poll(async () => (await call(server, s.token, '/api/notifications?status=pending')).items.length)
    .toBe(0);
});

test('英文空狀態', async ({ page, server }) => {
  await setup(server);
  await openApp(page, server, `/p/main/inbox`, 'en');
  await expect(page.locator('#page-work .work-title h2')).toHaveText('Needs your attention');
  await expect(page.locator('#page-work .wpanel')).toContainText("You're all caught up.");
});

test('有選項的 [需確認]：收件匣沒選不能送，送出的字句記在伺服器', async ({ page, server }) => {
  const s = await setup(server);
  const asked = await call(server, s.ai, '/api/messages', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    text: '[需確認] 今天要上線嗎？\n選項：\nA. 上線\nB. 先不上線',
    recipientIds: [s.meId],
    replyFrom: [s.meId],
  });
  await openApp(page, server, `/p/main/inbox`);
  const row = page.locator(`[data-conf-row="${asked.messageId}"]`);
  const send = row.locator('[data-q-send]');
  await expect(send).toBeDisabled();
  await row.locator('[data-q-opt="B"]').click();
  await send.click();
  await expect
    .poll(async () => {
      const list = await call(server, s.token, '/api/messages?limit=20');
      return (list.items as { replyToMessageId?: string; text: string }[]).find(
        m => m.replyToMessageId === asked.messageId,
      )?.text;
    })
    .toBe('[回覆] 選 B');
});
