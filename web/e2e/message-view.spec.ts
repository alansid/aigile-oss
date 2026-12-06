// 訊息顯示改版回歸測試（精簡／完整檢視、紅線、換日分隔、卡片串收折與英文介面）
import { expect } from '@playwright/test';
import { react, test } from './server';

test('message-view-ui: 精簡/完整檢視、紅線、換日分隔、卡片串收折與英文介面', async ({ page, server }) => {
  test.slow();
  const PJ = '預設專案';
  const token = await server.createAdmin();
  const me = (await fetch(`${server.url}/api/me`, { headers: { Authorization: `Bearer ${token}` } }).then(r =>
    r.json(),
  )) as { participantId: string };
  const mkAi = async (name: string, roleKey: string) =>
    (await server.post(
      '/api/my-ais',
      {
        projects: [PJ],
        roleKey,
        role: roleKey,
        name,
        duties: 'x',
        style: 'x',
        autonomy: 'x',
        mustConfirm: 'x',
        handoff: 'x',
      },
      token,
    )) as { participantId: string; token: string };
  const pg = await mkAi('小安的程式開發助手', 'PG');
  const po = await mkAi('claude-PO', 'PO');
  const ux = await mkAi('UX', 'UX');

  let n = 0;
  const post = (t: string, body: Record<string, unknown>) =>
    server.post('/api/messages', { project: PJ, requestId: `mv_${n++}`, ...body }, t) as Promise<{
      messageId: string;
    }>;

  for (const [a, r] of [
    [pg, 'PG'],
    [po, 'PO'],
    [ux, 'UX'],
  ] as const) {
    await post(a.token, {
      text: `[AI 簽到] 我是林小安的助手，角色為 ${r}。已成功連線，目前可接受指定任務。`,
    });
  }
  await post(token, {
    text: '大家好，這週目標是把技能同步做完，再整體驗收一次畫面。',
    audience: 'all',
  });
  const c1 = (await server.post(
    '/api/cards',
    {
      requestId: 'mv-c1',
      project: PJ,
      title: '登入頁手機版跑版',
      ownerId: po.participantId,
      status: '待處理',
    },
    token,
  )) as { cardId: string };
  await server.post(
    `/api/cards/${c1.cardId}/handover`,
    { toId: pg.participantId, progress: '登入頁手機版跑版', nextStep: '請程式開發助手處理' },
    po.token,
  );
  const take = await post(pg.token, {
    text: `[接單] ${c1.cardId} 收到，先重現再修。`,
    cardId: c1.cardId,
    replyFrom: [],
  });
  const prog = await post(pg.token, {
    text: `[進度] ${c1.cardId} 已修好，等驗收。`,
    cardId: c1.cardId,
    replyFrom: [],
  });
  const ask = await post(pg.token, {
    text: '[需確認] 搜尋框要不要支援模糊比對？\n\n問題1：要不要做模糊比對？\nA. 要，打錯一個字也找得到\nB. 不要，維持完全比對\n\n問題2：結果要不要高亮？\nA. 要\nB. 不要',
    recipientIds: [me.participantId],
    replyFrom: [me.participantId],
  });
  await post(ux.token, {
    text: '[完成] 上傳技能視窗改版驗收通過；桌機、手機、淺色、深色都看過。',
    replyFrom: [],
  });

  const list = (await fetch(`${server.url}/api/messages?limit=50`, {
    headers: { Authorization: `Bearer ${token}` },
  }).then(r => r.json())) as {
    items: Array<{ messageId: string; sequence: number }>;
  };
  const takeSeq = list.items.find(m => m.messageId === take.messageId)?.sequence ?? 0;
  expect(takeSeq).toBeGreaterThan(1);

  const openView = async (
    view: 'slim' | 'full',
    opts: { w?: number; seen?: number; theme?: 'light' | 'dark'; lang?: 'zh' | 'en' } = {},
  ) => {
    const { w = 1280, seen = takeSeq - 1, theme = 'light', lang = 'zh' } = opts;
    await page.setViewportSize({ width: w, height: w < 700 ? 1100 : 1000 });
    await page.emulateMedia({ colorScheme: theme });
    await page.goto(`${server.url}/api/health`);
    await page.evaluate(
      ({ tok, l, v, s, pj }) => {
        localStorage.setItem('aigile-switch-token', tok);
        localStorage.setItem('aigile-lang', l);
        localStorage.setItem('aigile-switch-view', v);
        if (s) localStorage.setItem(`aigile-seen:${pj}`, String(s));
        else localStorage.removeItem(`aigile-seen:${pj}`);
      },
      { tok: token, l: lang, v: view, s: seen, pj: PJ },
    );
    await page.goto(`${server.url}/p/main/messages`);
    await expect(page.getByTestId('app')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('#messages .msg, #messages .flow-line').first()).toBeVisible({
      timeout: 15000,
    });
  };

  // ---------- 完整（電腦） ----------
  await openView('full');
  await expect(page.locator('#ask-bar')).toHaveCount(0);
  const seenInfo = await page.evaluate(() => {
    const l = document.querySelector('#seen-line');
    return l ? { text: (l as HTMLElement).innerText.trim(), next: l.nextElementSibling?.id || '' } : null;
  });
  expect(seenInfo).toEqual({ text: '以下是新訊息', next: `msg-${take.messageId}` });

  const times = await page
    .locator('#messages .msg-time')
    .evaluateAll(els => els.map(e => (e.textContent ?? '').trim()));
  expect(times.length).toBeGreaterThanOrEqual(5);
  expect(times.every(x => /^\d{2}:\d{2}$/.test(x))).toBe(true);
  await expect(page.locator('#messages .day-div').first()).toHaveText(/^今天 \d+\/\d+$/);
  await expect(page.locator('#messages .msg-line2, #messages .recipients')).toHaveCount(0);
  await expect(page.locator('#messages .msg-line1 .to-all').first()).toContainText('全體');
  const askHead = await page.locator(`#msg-${ask.messageId} .msg-line1`).innerText();
  expect(askHead).toMatch(/→ 你/);
  expect(askHead).not.toMatch(/要你回覆/);

  const askText = await page.locator(`#msg-${ask.messageId} .msg-text`).innerText();
  expect(askText).toMatch(/搜尋框要不要支援模糊比對/);
  expect(askText).not.toMatch(/打錯一個字也找得到|維持完全比對|問題1/);
  await expect(page.locator(`#msg-${ask.messageId} .q-opt`, { hasText: '打錯一個字也找得到' })).toBeVisible();

  const grp = page.locator('#messages .cgrp', { has: page.locator(`#msg-${prog.messageId}`) });
  await expect(grp.locator('.cg-more')).toHaveCount(0);
  expect(await grp.locator('article.msg').count()).toBeGreaterThanOrEqual(3);
  await expect(grp.locator(`#msg-${take.messageId}.thin`)).toHaveCount(1);
  const progText = await grp.locator(`#msg-${prog.messageId} .msg-text`).innerText();
  expect(progText).not.toContain(c1.cardId);
  expect(progText).toContain('已修好，等驗收');
  const takeText = await grp.locator(`#msg-${take.messageId}`).innerText();
  expect(takeText).not.toContain(c1.cardId);
  await expect(grp.locator('.cg-head')).toContainText(/\d+ 則 · \d{2}:\d{2}/);
  await expect(page.locator('#messages > .msg.thin')).toHaveCount(3);
  await expect(page.locator('#messages .ci-line')).toHaveCount(0);

  // ---------- 精簡（電腦） ----------
  await openView('slim');
  await expect(page.locator('#messages')).toHaveClass(/slim-view/);
  await expect(page.locator('#messages .ci-line')).toHaveCount(1);
  await expect(page.locator('#messages .ci-line')).toContainText(
    /3 個 AI 上線：小安的程式開發助手、claude-PO、UX/,
  );
  const sgrp = page.locator('#messages .cgrp', { has: page.locator(`#msg-${prog.messageId}`) });
  await expect(sgrp.locator('article.msg')).toHaveCount(1);
  await expect(sgrp.locator('.cg-more')).toContainText(/^▸ 前面 \d+ 則：.*claude-PO 交接/);
  await sgrp.locator('.cg-more').click();
  expect(await sgrp.locator('article.msg').count()).toBeGreaterThan(2);
  await sgrp.locator('[data-grp-close]').click();
  await expect(sgrp.locator('article.msg')).toHaveCount(1);
  await page.locator('#messages .ci-line').click();
  await expect(page.locator('#messages .ci-line')).toHaveCount(0);
  if (react) await page.getByRole('button', { name: /^(Filter|篩選) ▾$/ }).click();
  await page.evaluate(() => {
    const el = document.querySelector('[data-msg-view="full"]') as HTMLElement | null;
    el?.click();
  });
  await expect(page.locator('#messages')).not.toHaveClass(/slim-view/);
  expect(await page.evaluate(() => localStorage.getItem('aigile-switch-view'))).toBe('full');

  // ---------- 英文介面 ----------
  await openView('slim', { lang: 'en' });
  await expect(page.locator('#seen-line')).toHaveText('New messages below', { timeout: 15000 });
  await expect(page.locator('#messages .day-div').first()).toHaveText(/^Today \d+\/\d+$/);
  await expect(page.locator('#messages .ci-line b')).toHaveText('3 AIs online');
  await expect(page.locator('#messages .ci-line')).toContainText(
    /3 AIs online: 小安的程式開發助手, claude-PO, UX \d{2}:\d{2}$/,
  );
  await expect(page.locator('#messages .to-all').first()).toHaveText(/Everyone/);
  await expect(page.locator('#messages .cg-more').first()).toHaveText(
    /^▸ \d+ earlier messages?: .*claude-PO Handover/i,
  );
  await expect(page.locator('#messages .cg-meta').first()).toHaveText(/^\d+ messages · \d{2}:\d{2} ›$/);

  await openView('full', { lang: 'en' });
  await expect(page.locator(`#msg-${ask.messageId} .msg-line1`)).toContainText(/→ you/);
  await expect(page.locator('#seen-line')).toHaveText('New messages below');

  // 沒記過上次看到的就沒有紅線
  await openView('full', { seen: 0 });
  await expect(page.locator('#seen-line')).toHaveCount(0);

  // 手機（精簡、深色）
  await openView('slim', { w: 390, theme: 'dark' });
  await expect(page.locator('#messages .ci-line')).toHaveCount(1);
  const noOverflow = await page.evaluate(() => {
    const el = document.querySelector('#messages');
    return !!el && el.scrollWidth <= el.clientWidth + 1;
  });
  expect(noOverflow).toBe(true);
});
