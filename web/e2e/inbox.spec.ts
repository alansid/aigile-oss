// 要你處理（舊版 public/ 與新版 dist/ 共跑）；寫入一律問伺服器核對
import path from 'node:path';
import { expect, type Page } from '@playwright/test';
import { call, openApp, requestId, reviewCard, setup, sql } from './board-helpers';
import { test, type Server } from './server';

const PROJECT = '預設專案';
const openItem = (page: Page, id: string) =>
  page.locator(`[data-response-item="${id}"] .attention-question`).click();

test('待回覆事項在 1280 畫面按動作分三類', async ({ page, server }) => {
  const s = await setup(server);
  const post = (text: string, cardId?: string) =>
    call(server, s.ai, '/api/messages', 'POST', {
      requestId: requestId(),
      project: PROJECT,
      cardId,
      text,
      recipientIds: [s.meId],
      replyFrom: [s.meId],
    });
  const card = await reviewCard(server, s, PROJECT, '驗收專案摘要');
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XbSgAAAAASUVORK5CYII=',
    'base64',
  );
  const uploaded = await fetch(
    `${server.url}/api/projects/${encodeURIComponent(PROJECT)}/docs?name=report.png&declared=true`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${s.token}` },
      body: png,
    },
  );
  expect(uploaded.ok).toBe(true);
  const { doc } = await uploaded.json();
  await call(server, s.ai, '/api/messages', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    cardId: card.cardId,
    text: '[完成] 附驗收截圖',
    replyFrom: [],
    docIds: [doc.docId],
  });
  const question = await post('[需確認] 頁面要使用哪個名稱？\n選項：\nA. 專案總覽\nB. 專案首頁', card.cardId);
  sql(
    server,
    'UPDATE messages SET created_at = ? WHERE id = ?',
    new Date(Date.now() - 26 * 3600_000).toISOString(),
    question.messageId,
  );
  const approval = await post('[需確認] 請同意提交報表變更\n請同意 commit：' + 'a'.repeat(40));
  await page.setViewportSize({ width: 1280, height: 900 });
  await openApp(page, server, '/p/main/inbox');
  await expect(page.getByText('頁面要使用哪個名稱？').first()).toBeVisible();
  await expect(page.getByText('驗收專案摘要').first()).toBeVisible();
  await expect(page.getByText('請同意提交報表變更').first()).toBeVisible();
  if (!process.env.PLAT833_BEFORE) {
    const groups = page.locator('.attention-group > .wsugg-head h3');
    await expect(groups).toHaveText(['要回答', '要驗收', '要同意']);
    const item = page.locator(`[data-response-item="message:${question.messageId}"]`);
    await expect(item.locator('.attention-source')).toContainText(card.cardId);
    await expect(item.locator('.attention-overdue')).toHaveText('等 1 天');
    await expect(item.getByRole('button', { name: 'A 專案總覽' })).toBeVisible();
    await expect(page.getByRole('button', { name: '看截圖' })).toBeVisible();
    await expect(page.getByRole('button', { name: '不同意', exact: true })).toBeVisible();
    const fits = await page.getByTestId('inbox-page').evaluate(el => el.scrollWidth <= el.clientWidth);
    expect(fits).toBe(true);
  }
  if (process.env.PLAT833_SHOTS) {
    await page.screenshot({
      path: path.join(process.env.PLAT833_SHOTS, process.env.PLAT833_BEFORE ? 'before.png' : 'after.png'),
      animations: 'disabled',
    });
    if (!process.env.PLAT833_BEFORE) {
      await openItem(page, `message:${question.messageId}`);
      await expect(
        page.locator(`[data-conf-row="${question.messageId}"] [data-q-opt]`).first(),
      ).toBeVisible();
      await page.screenshot({
        path: path.join(process.env.PLAT833_SHOTS, 'expanded.png'),
        animations: 'disabled',
      });
    }
  }
  if (!process.env.PLAT833_BEFORE) {
    await page.getByRole('button', { name: '看截圖' }).click();
    const screenshots = page.getByRole('dialog', { name: /驗收截圖/ });
    await expect(screenshots.getByText('report.png')).toBeVisible();
    await screenshots.getByRole('button', { name: '關閉' }).click();
    await page.getByRole('button', { name: '不同意', exact: true }).click();
    const decline = page.getByRole('dialog', { name: '不同意這項請示' });
    await decline.getByRole('button', { name: '送出不同意' }).click();
    await expect(decline).toContainText('請寫不同意的原因');
    await decline.getByRole('textbox').fill('內容還需要修改');
    await decline.getByRole('button', { name: '送出不同意' }).click();
    await expect
      .poll(
        async () =>
          (await call(server, s.token, '/api/messages?limit=50')).items.find(
            (item: { replyToMessageId?: string }) => item.replyToMessageId === approval.messageId,
          )?.text,
      )
      .toBe('[回覆] 不同意。內容還需要修改');
  }
});

test('事項過期或由別人先答時會短暫顯示灰色理由', async ({ page, server }) => {
  const s = await setup(server);
  const joined = await server.post('/api/join', { name: '另一位驗收人', role: 'QA' });
  const otherId = joined.participant.participantId as string;
  await call(server, s.token, '/api/members/matrix', 'PUT', {
    changes: [{ id: otherId, projects: [PROJECT] }],
  });
  const ask = (text: string, ids: string[]) =>
    call(server, s.ai, '/api/messages', 'POST', {
      requestId: requestId(),
      project: PROJECT,
      text,
      recipientIds: ids,
      replyFrom: [s.meId],
    });
  const shared = await ask('[需確認] 要先看摘要嗎？', [s.meId, otherId]);
  const expired = await ask('[需確認] 要不要延後？', [s.meId]);
  await openApp(page, server, '/p/main/inbox');
  await expect(page.locator(`[data-response-item="message:${shared.messageId}"]`)).toBeVisible();
  await expect(page.locator(`[data-response-item="message:${expired.messageId}"]`)).toBeVisible();
  await call(server, joined.token, '/api/messages', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    text: '[回覆] 先看摘要',
    replyToMessageId: shared.messageId,
    recipientIds: [s.meId],
  });
  await expect(page.locator('[data-response-closed="answered"]')).toContainText('已由 另一位驗收人 回答', {
    timeout: 15_000,
  });
  await call(server, s.token, `/api/decisions/${expired.messageId}/resolve`, 'POST');
  await expect(page.locator('[data-response-closed="expired"]')).toContainText('要不要延後？', {
    timeout: 15_000,
  });
  if (process.env.PLAT833_SHOTS) {
    await expect(page.locator('[data-response-closed="answered"]')).toBeVisible();
    await page.screenshot({
      path: path.join(process.env.PLAT833_SHOTS, 'closed.png'),
      animations: 'disabled',
    });
  }
});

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
  const notice = await call(server, s.ai, '/api/messages', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    text: long,
    recipientIds: [s.meId],
    replyFrom: [s.meId],
  });
  await page.setViewportSize({ width: 700, height: 800 });
  await openApp(page, server, `/p/main/inbox`);
  await openItem(page, `message:${notice.messageId}`);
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

  await openItem(page, `message:${first}`);
  const row = page.locator(`[data-conf-row="${first}"]`);
  await row.locator('textarea').fill('用藍色');
  await row.locator('textarea').press('Enter');
  await expect(row).toHaveCount(0, { timeout: 10_000 });
  const messages = async () => (await call(server, s.token, '/api/messages?limit=50')).items;
  // 舊版的快速回覆框會寫成「同意照辦。…」，這裡只核對回覆內容有送到
  await expect
    .poll(async () => (await messages()).some((m: { text: string }) => /^\[回覆\] .*用藍色/.test(m.text)))
    .toBe(true);

  await openItem(page, `message:${second}`);
  await page.locator(`[data-todo-resolve="${second}"]`).click();
  await expect(page.locator(`[data-conf-row="${second}"]`)).toHaveCount(0);
  await expect
    .poll(async () => !!(await call(server, s.token, `/api/messages/${second}`)).resolution)
    .toBe(true);

  await openItem(page, `decision:${decision.cardId}`);
  const dcard = page.locator(`[data-dcard="${decision.cardId}"]`);
  await dcard
    .getByRole('button', { name: /上線」/ })
    .first()
    .click();
  await expect(dcard).toHaveCount(0);
  expect((await call(server, s.token, `/api/cards/${decision.cardId}`)).decision.result).toBe('上線');
});

test('「要回答」可以處理 AI 建議，私訊仍留在訊息通知', async ({ page, server }) => {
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
  await page.getByRole('button', { name: '要回答 2' }).click();

  await openItem(page, `suggestion:${a}`);
  await page.locator(`[data-sugg-apply="${a}"]`).click();
  await expect(page.locator(`[data-sugg-row="${a}"]`)).toHaveCount(0);
  await openItem(page, `suggestion:${b}`);
  await page.locator(`[data-sugg-skip="${b}"]`).click();
  await expect(page.locator(`[data-sugg-row="${b}"]`)).toHaveCount(0);
  const titles = (await call(server, s.token, '/api/cards?limit=50')).items.map(
    (c: { title: string }) => c.title,
  );
  expect(titles).toContain('建議甲');
  expect(titles).not.toContain('建議乙');

  await expect(page.getByText('私下跟你說一聲')).toHaveCount(0);
  const pending = (await call(server, s.token, '/api/notifications?status=pending')).items;
  expect(pending.some((notice: { dm?: boolean }) => notice.dm)).toBe(true);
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
  await openItem(page, `message:${asked.messageId}`);
  const row = page.locator(`[data-conf-row="${asked.messageId}"]`);
  const send = row.locator('[data-q-send]');
  await expect(send).toBeDisabled();
  await row.locator('[data-q-opt="B"]').click();
  await send.click();
  await row.getByRole('button', { name: '復原' }).click();
  const current = await call(server, s.token, '/api/messages?limit=20');
  expect(
    current.items.some((m: { replyToMessageId?: string }) => m.replyToMessageId === asked.messageId),
  ).toBe(false);
  await expect(row.locator('[data-q-opt="B"]')).toHaveAttribute('aria-checked', 'true');
  await send.click();
  await expect
    .poll(
      async () => {
        const list = await call(server, s.token, '/api/messages?limit=20');
        return (list.items as { replyToMessageId?: string; text: string }[]).find(
          m => m.replyToMessageId === asked.messageId,
        )?.text;
      },
      { timeout: 10_000 },
    )
    .toBe('[回覆] 選 B');
});
