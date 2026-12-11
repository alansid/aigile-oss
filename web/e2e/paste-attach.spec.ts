// 原 scripts/paste-attach-ui-test.js：卡片回覆、決策、[需確認]、退回、交接的附件格（📎 選檔或 Ctrl+V 貼上）
// 舊版 public/ 與新版 dist/ 共跑；寫入都對伺服器結果
import { expect, type Locator, type Page } from '@playwright/test';
import { test, type Server } from './server';
import { ok, tokenLogin, noHScroll } from './settings-helpers';
import { aiToken } from './skill-helpers';

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PJ = '預設專案';
const SHOT = /^1\. 截圖-\d{8}-\d{6}\.png$/;
const SHOT2 = /^2\. 截圖-\d{8}-\d{6}-2\.png$/;
const DESK_HINT = 'Enter 送出 · Shift+Enter 換行 · 可直接貼上截圖';

interface Msg {
  messageId: string;
  text: string;
  replyToMessageId?: string;
  file?: { name: string };
  files?: { name: string }[];
}

async function setup(server: Server) {
  const lin = await ok(server, null, '/api/join', 'POST', { name: '林志明', role: 'PO' });
  const chen = await ok(server, null, '/api/join', 'POST', { name: '陳大文', role: 'PG' });
  const token = lin.token as string;
  const me = lin.participant.participantId as string;
  const other = chen.participant.participantId as string;
  await ok(server, token, `/api/participants/${other}/projects`, 'PUT', { projects: [PJ] });
  const x = 'x';
  const made = await ok(server, token, '/api/my-ais', 'POST', {
    projects: [PJ],
    ...{ roleKey: 'PG', role: 'PG', name: '程式開發助手' },
    ...{ duties: x, style: x, autonomy: x, mustConfirm: x, handoff: x },
  });
  const ai = made.participantId as string;
  const aiTok = aiToken(server, ai);
  let n = 0;
  const card = async (tok: string, body: Record<string, unknown>) =>
    (await ok(server, tok, '/api/cards', 'POST', { requestId: `pau_${++n}`, project: PJ, ...body })) as {
      cardId: string;
    };
  /** AI 做完交給林志明驗收 */
  const toVerify = async (title: string) => {
    const c = await card(aiTok, { title, ownerId: ai, status: '進行中' });
    const body = { toId: me, progress: '做好了', nextStep: '請驗收' };
    await ok(server, aiTok, `/api/cards/${c.cardId}/handover`, 'POST', body);
    return c;
  };
  const msgs = async () =>
    (await ok(server, token, `/api/messages?project=${encodeURIComponent(PJ)}&limit=100`)).items as Msg[];
  const msg = async (id: string) => (await ok(server, token, `/api/messages/${id}`)) as Msg;
  const attachments = async (cardId: string) =>
    ((await ok(server, token, `/api/cards/${cardId}`)).attachments ?? []) as { name: string }[];
  return { token, me, other, ai, aiTok, card, toVerify, msgs, msg, attachments };
}

async function go(page: Page, server: Server, token: string, path: string, lang = 'zh') {
  await page.goto(`${server.url}/login`);
  await page.evaluate(l => localStorage.setItem('aigile-lang', l), lang);
  await tokenLogin(page, server, token, path);
}

/** 對輸入框貼上 count 張截圖 */
const paste = (target: Locator, count: number) =>
  target.evaluate(
    (el, { n, b64 }) => {
      const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      const data = new DataTransfer();
      for (let i = 0; i < n; i++) data.items.add(new File([bytes], 'image.png', { type: 'image/png' }));
      (el as HTMLElement).focus();
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    },
    { n: count, b64: PNG },
  );

const grid = (page: Page, key: string) => page.locator(`[data-att-grid="${key}"]`);
const cells = (page: Page, key: string) => grid(page, key).locator('.up-cell');
const names = async (page: Page, key: string) =>
  (await cells(page, key).locator('figcaption').allInnerTexts()).map(t =>
    t
      .replace(/\s+/g, ' ')
      .replace(/ [\d.]+ [KM]?B$/, '')
      .trim(),
  );
/** 附件格所在的整個輸入框 */
const attBox = (page: Page, key: string) => page.locator('.att-box', { has: grid(page, key) });
const columns = (page: Page, key: string) =>
  grid(page, key)
    .locator('.up-grid')
    .evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length);

async function openCard(page: Page, cardId: string) {
  await page.locator(`[data-card="${cardId}"]`).first().click();
  await expect(page.locator('#card-drawer .dcompose')).toBeVisible();
  await page.locator('#card-drawer .dcompose-open').click();
}
async function openCardReply(page: Page, cardId: string) {
  await openCard(page, cardId);
  const open = page.locator(`[data-inl-open="k:${cardId}"]`);
  const input = page.locator(`[data-inl-text="k:${cardId}"]`);
  await expect(open.or(input).first()).toBeVisible();
  if (await open.isVisible()) await open.click();
  await expect(input).toBeVisible();
  return input;
}
async function openHandover(page: Page, cardId: string) {
  await openCard(page, cardId);
  await page.locator('#card-drawer [data-cmode="handover"]').click();
  const input = page.locator(`.dcompose [data-cdraft="h:${cardId}"]`);
  await expect(input).toBeVisible();
  return input;
}
async function openReject(page: Page, cardId: string) {
  await page.locator(`[data-ver-no="${cardId}"]`).click();
  await expect(page.locator('#rj-input')).toBeVisible();
}

test.describe('電腦 1280', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('卡片回覆、決策、需確認、退回、交接的附件格', async ({ page, server }) => {
    test.setTimeout(120_000);
    const s = await setup(server);
    const kReply = await s.card(s.token, { title: '搜尋框打中文會被吃字', ownerId: s.ai, status: '進行中' });
    const dCard = await s.card(s.aiTok, {
      type: '決策',
      title: '截圖放哪裡',
      question: '截圖要放卡片欄位嗎？',
      options: ['放', '不放'],
      deciderId: s.me,
    });
    const vCard = await s.toVerify('退回附三張');
    const hCard = await s.card(s.token, { title: '交接附圖', ownerId: s.me, status: '進行中' });
    const ask = await ok(server, s.aiTok, '/api/messages', 'POST', {
      project: PJ,
      requestId: 'pau_ask',
      text: '[需確認] 搜尋框要不要支援注音？\n選項：\nA. 要\nB. 先不要',
      recipientIds: [s.me],
      replyFrom: [s.me],
    });

    // A 卡片回覆
    const kk = `k:${kReply.cardId}`;
    await go(page, server, s.token, '/p/main/work');
    const reply = await openCardReply(page, kReply.cardId);
    const root = page.locator(`[data-inl-root="${kk}"]`);
    await expect(cells(page, kk)).toHaveCount(0);
    await expect(root.locator('[data-att-pick]')).toBeVisible();
    await expect(root.locator('.att-hint')).toHaveText(DESK_HINT, { useInnerText: true });
    await expect(root.locator('.att-bar [data-inl-at]')).toBeVisible();
    const send = root.locator('.att-bar [data-inl-act=send]');
    await expect(send).toBeVisible();
    await paste(reply, 2);
    await expect(cells(page, kk)).toHaveCount(2);
    const attached = await names(page, kk);
    expect(attached[0]).toMatch(SHOT);
    expect(attached[1]).toMatch(SHOT2);
    // 抽屜底部輸入區的附件縮成小標籤
    await expect(grid(page, kk).locator('.up-th').first()).toBeHidden();
    await expect(grid(page, kk).locator('.up-add')).toBeHidden();
    await expect(page.locator(`[data-att-decl="${kk}"]`)).toHaveCount(0);
    expect(
      await attBox(page, kk).evaluate(el => [...el.children].map(x => x.className.split(' ')[0])),
    ).toEqual(['att-grid', 'inl-field', 'att-bar']);
    await expect(send).toBeEnabled(); // 只有附圖也能送
    await reply.fill('@程式開發助手 修好了，1 是修改前、2 是修改後');
    const before = (await s.msgs()).length;
    await reply.press('Shift+Enter');
    await expect(reply).toHaveValue(/\n/);
    expect((await s.msgs()).length).toBe(before);
    await reply.fill('@程式開發助手 修好了，1 是修改前、2 是修改後\n請再看一次。');
    await root.locator('.att-bar').scrollIntoViewIfNeeded();
    expect(
      await root.evaluate(el => {
        const hint = el.querySelector('.att-hint')!;
        const button = el.querySelector('[data-inl-act=send]')!;
        return (
          hint.scrollWidth <= hint.clientWidth + 1 &&
          hint.getBoundingClientRect().right <= button.getBoundingClientRect().left
        );
      }),
    ).toBe(true);
    await reply.press('Enter');
    const head = `[回覆] ${kReply.cardId}：`;
    await expect.poll(async () => (await s.msgs()).some(m => m.text.startsWith(head))).toBe(true);
    // 附件存成卡片附件（永久），訊息只有文字
    expect((await s.msgs()).find(m => m.text.startsWith(head))!.text).toMatch(/修改後\n請再看一次。$/);
    await expect.poll(async () => (await s.attachments(kReply.cardId)).length).toBe(2);
    expect((await s.attachments(kReply.cardId)).map(f => f.name)).toEqual(
      attached.map(c => c.replace(/^\d\. /, '')),
    );
    await expect(cells(page, kk)).toHaveCount(0);

    // B 決策回覆：Shift+Enter 換行、不送出
    const ck = `c:${dCard.cardId}`;
    await go(page, server, s.token, '/p/main/inbox');
    await page.locator(`[data-response-item="decision:${dCard.cardId}"] .attention-question`).click();
    const decision = page.locator(`[data-inl-text="${ck}"]`);
    await expect(attBox(page, ck).locator('.att-hint')).toHaveText(
      'Enter 只留言 · Shift+Enter 換行 · 可直接貼上截圖',
      { useInnerText: true },
    );
    await decision.fill('照這張圖放');
    const countB = (await s.msgs()).length;
    await decision.press('Shift+Enter');
    await expect(decision).toHaveValue(/\n/);
    expect((await s.msgs()).length).toBe(countB);
    await paste(decision, 1);
    await expect(cells(page, ck)).toHaveCount(1);
    await page.locator(`[data-inl="${ck}"][data-inl-act=decide][data-result="放"]`).click();
    await expect
      .poll(async () => (await ok(server, s.token, `/api/cards/${dCard.cardId}`)).status)
      .toBe('已完成');
    const decided = async () =>
      (await s.msgs()).filter(
        m => m.text.startsWith('[通知]') && m.text.includes(dCard.cardId) && m.text.includes('決定「放」'),
      );
    await expect.poll(async () => (await decided()).length).toBeGreaterThan(0);
    expect((await s.msg((await decided()).at(-1)!.messageId)).file?.name).toMatch(/^截圖-/);

    // C [需確認] 回覆
    const qk = `q:${ask.messageId}`;
    await go(page, server, s.token, '/p/main/messages');
    const answer = page.locator(`[data-q-text="${ask.messageId}"]`);
    await expect(answer).toBeVisible();
    await page.locator(`[data-q-opt="A"][data-qm="${ask.messageId}"]`).click();
    await paste(answer, 1);
    await expect(cells(page, qk)).toHaveCount(1);
    await expect(attBox(page, qk).locator('.att-hint')).toHaveText(DESK_HINT, { useInnerText: true });
    await answer.fill('注音也要，見圖');
    await answer.press('Enter');
    await expect
      .poll(async () => (await s.msgs()).some(m => m.replyToMessageId === ask.messageId))
      .toBe(true);
    const answered = (await s.msgs()).filter(m => m.text.startsWith('[回覆] 選 A')).at(-1)!;
    expect(answered.text).toMatch(/^\[回覆\] 選 A。注音也要，見圖\n\[文件\] 1 個檔案/);
    expect((await s.msg(answered.messageId)).file?.name).toMatch(/^截圖-/);

    // D 退回
    const rk = `rj:${vCard.cardId}`;
    await go(page, server, s.token, '/p/main/inbox');
    await openReject(page, vCard.cardId);
    await expect(page.locator('#rj-file')).toHaveCount(0);
    const reason = page.locator('#rj-input');
    await paste(reason, 3);
    await expect(cells(page, rk)).toHaveCount(3);
    await expect(attBox(page, rk).locator('.att-hint')).toHaveText('Enter 換行 · 可直接貼上截圖', {
      useInnerText: true,
    });
    await expect(page.locator(`[data-att-decl="${rk}"]`)).toHaveCount(0);
    await reason.fill('搜尋框打「台北」還是會吃字，見截圖 1～3。');
    await reason.press('Enter');
    await expect(reason).toBeVisible();
    await expect(reason).toHaveValue(/\n/);
    await reason.fill('搜尋框打「台北」還是會吃字，見截圖 1～3。');
    await grid(page, rk).locator('[data-up-view="1"]').click();
    const viewer = page.locator('.viewer');
    await expect(viewer).toBeVisible();
    await expect(page.locator('.vw-title')).toHaveText(/^2 \/ 3 · 截圖-\d{8}-\d{6}-2\.png/);
    // 大圖疊在退回框上面
    await expect
      .poll(() =>
        page.locator('.viewer .vw-x').evaluate(el => {
          const r = el.getBoundingClientRect();
          return (
            r.width > 0 &&
            !!document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.viewer')
          );
        }),
      )
      .toBe(true);
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
    await expect(reason).toBeVisible(); // Esc 只關大圖
    const reject = page.locator('[data-rj="1"]');
    await expect(reject).toBeEnabled();
    await expect(page.locator('.confirm-root .up-add .k-desk')).toBeVisible();
    expect(
      await page.locator('.confirm-root .up-add .k-desk').evaluate(el => el.getClientRects().length),
    ).toBe(1);
    await reject.click();
    await expect(reason).toHaveCount(0);
    await expect.poll(async () => (await s.msgs()).some(m => m.text.startsWith('[退回]'))).toBe(true);
    const back = (await s.msgs()).filter(m => m.text.startsWith('[退回]')).at(-1)!;
    expect(back.text).toMatch(/：搜尋框打「台北」還是會吃字，見截圖 1～3。\n\[文件\] 3 個檔案/);
    expect((await s.msg(back.messageId)).files).toHaveLength(3);

    // E 交接
    const hk = `h:${hCard.cardId}`;
    await go(page, server, s.token, '/p/main/work');
    const handover = await openHandover(page, hCard.cardId);
    await page.locator('.dcompose select[data-ho-to]').selectOption(s.other, { force: true });
    await handover.fill('做到一半，看圖');
    await handover.press('Enter');
    await expect(handover).toHaveValue(/\n/);
    await handover.fill('做到一半，看圖');
    await expect(page.locator('.dcompose .ho-hint')).toContainText('交接後負責人變');
    await paste(handover, 1);
    await expect(cells(page, hk)).toHaveCount(1);
    await page.locator('.dcompose [data-act=ho-go]').click();
    const handed = async () =>
      (await s.msgs()).filter(m => m.text.startsWith('[交接]') && m.text.includes(hCard.cardId));
    await expect.poll(async () => (await handed()).length).toBeGreaterThan(0);
    expect((await handed()).at(-1)!.text).toContain('做到一半，看圖');
    await expect
      .poll(async () => (await s.attachments(hCard.cardId)).some(f => f.name.startsWith('截圖-')))
      .toBe(true);
  });

  test('英文介面：附件格、提示、退回框都有翻', async ({ page, server }) => {
    const s = await setup(server);
    const card = await s.toVerify('英文退回');
    const rk = `rj:${card.cardId}`;
    await go(page, server, s.token, '/p/main/inbox', 'en');
    await openReject(page, card.cardId);
    const root = page.locator('.confirm-root');
    const reason = page.locator('#rj-input');
    await paste(reason, 2);
    await expect(cells(page, rk)).toHaveCount(2);
    await reason.fill('Typing Chinese in the search box still drops characters; see screenshots 1-2.');
    await expect(root.locator('label[for=rj-input]')).toHaveText(/^Reason \(required/);
    await expect(reason).toHaveAttribute(
      'placeholder',
      'What is wrong and how to fix it; you can paste screenshots',
    );
    await expect(root.locator('.att-hint')).toHaveText('Enter for a new line · paste screenshots directly', {
      useInnerText: true,
    });
    await expect
      .poll(() =>
        root.locator('.att-count').evaluate(el => [...el.children].map(x => x.textContent!.trim()).join(' ')),
      )
      .toBe('2 screenshots (up to 4, 2 MB each)');
    expect(
      await root.locator('.att-count b + span').evaluate(el => parseFloat(getComputedStyle(el).marginLeft)),
    ).toBeGreaterThan(0); // 英文的括號前空一格
    await expect(root.locator('.up-add')).toHaveText('＋ Add another or paste with Ctrl+V', {
      useInnerText: true,
    });
    await expect(root.locator('.att-declare-t')).toHaveCount(0);
    await expect(root.locator('.up-tip')).toHaveText('Click a thumbnail to enlarge and check it');
    await expect(root.locator('[data-att-pick]')).toHaveAttribute(
      'aria-label',
      'Attach screenshots or files',
    );
    await expect(root.locator('[data-rj="1"]')).toHaveText('Send back');
  });
});

test.describe('手機 375（觸控）', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  test('卡片回覆、退回、交接的附件格', async ({ page, server }) => {
    test.setTimeout(90_000);
    const s = await setup(server);
    const kCard = await s.card(s.token, { title: '手機回覆', ownerId: s.ai, status: '進行中' });
    const vCard = await s.toVerify('手機退回');
    const hCard = await s.card(s.token, { title: '手機交接', ownerId: s.me, status: '進行中' });
    const mk = `k:${kCard.cardId}`;

    await go(page, server, s.token, '/p/main/work');
    const reply = await openCardReply(page, kCard.cardId);
    expect(await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)).toBe(false);
    const root = page.locator(`[data-inl-root="${mk}"]`);
    await paste(reply, 2);
    await expect(cells(page, mk)).toHaveCount(2);
    await expect(root.locator('.att-hint')).toHaveText('可附截圖', { useInnerText: true });
    expect(await root.locator('.att-hint .k-mob').evaluate(el => el.getClientRects().length)).toBe(1);
    await reply.fill('手機上看');
    const before = (await s.msgs()).length;
    await reply.press('Enter');
    await expect(reply).toHaveValue(/\n/);
    expect((await s.msgs()).length).toBe(before);
    expect(await noHScroll(page)).toBe(true);
    const pick = await root.locator('[data-att-pick]').boundingBox();
    expect(Math.min(pick!.width, pick!.height)).toBeGreaterThanOrEqual(44);
    await root.locator('.att-bar').scrollIntoViewIfNeeded();
    expect(await root.locator('.att-hint').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);

    const rk = `rj:${vCard.cardId}`;
    await go(page, server, s.token, '/p/main/inbox');
    await openReject(page, vCard.cardId);
    const reason = page.locator('#rj-input');
    await paste(reason, 3);
    await reason.fill('搜尋框打「台北」還是會吃字，見截圖 1～3。');
    await expect(cells(page, rk)).toHaveCount(3);
    expect(await columns(page, rk)).toBe(2);
    expect(await noHScroll(page)).toBe(true);
    // 捲到最底，📎 不能被底部按鈕列蓋住
    const attach = page.locator('.confirm-root [data-att-pick]');
    await attach.evaluate(el => {
      const body = document.querySelector('.confirm-root .modal-body')!;
      body.scrollTop = body.scrollHeight;
      el.scrollIntoView({ block: 'nearest' });
    });
    await expect
      .poll(() =>
        attach.evaluate(el => {
          const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return !!hit?.closest('[data-att-pick]');
        }),
      )
      .toBe(true);
    await expect(page.locator('[data-rj="1"]')).toBeEnabled();
    await page.locator('[data-rj="0"]').click();
    await expect(reason).toHaveCount(0);

    await go(page, server, s.token, '/p/main/work');
    const handover = await openHandover(page, hCard.cardId);
    await handover.fill('做到一半，看圖');
    await paste(handover, 2);
    await expect(cells(page, `h:${hCard.cardId}`)).toHaveCount(2);
    expect(await noHScroll(page)).toBe(true);
  });
});
