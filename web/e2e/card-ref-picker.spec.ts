// 原 scripts/card-ref-picker-ui-test.js：訊息、卡片輸入區、交接欄與私訊打 # 跳出卡片選單（中／英文、1280／375）
// 舊版 public/ 與新版 dist/ 共跑；寫入都對伺服器結果
import { expect, type Locator, type Page } from '@playwright/test';
import { test, type Server } from './server';
import { ok, tokenLogin } from './settings-helpers';

const PJ = '預設專案';

async function setup(server: Server) {
  const boss = await ok(server, null, '/api/join', 'POST', { name: '林小安', role: 'PO' });
  const token = boss.token as string;
  const me = boss.participant.participantId as string;
  const x = 'x';
  const made = await ok(server, token, '/api/my-ais', 'POST', {
    projects: [PJ],
    ...{ roleKey: 'PG', role: 'PG', name: '開發助手' },
    ...{ duties: x, style: x, autonomy: x, mustConfirm: x, handoff: x },
  });
  const ai = made.participantId as string;
  const other = (await ok(server, token, '/api/projects', 'POST', { name: '其他測試專案', code: 'OTH' }))
    .id as string;
  await ok(server, token, `/api/participants/${me}/projects`, 'PUT', {
    projects: [...(boss.participant.projects ?? [PJ]), other],
  });
  const project = `/api/projects/${encodeURIComponent(PJ)}`;
  await ok(server, token, `${project}/dm`, 'PUT', { on: true });
  // 四模式的測試卡走舊版人工驗收
  await ok(server, token, `${project}/flow-v2`, 'PUT', { on: false });

  let n = 0;
  const card = async (body: Record<string, unknown>) =>
    (await ok(server, token, '/api/cards', 'POST', {
      requestId: `crp_${++n}`,
      project: PJ,
      reason: 'r',
      ...body,
    })) as { cardId: string; version: number };
  const patch = (c: { cardId: string; version: number }, body: Record<string, unknown>) =>
    ok(server, token, `/api/cards/${c.cardId}`, 'PATCH', { ...body, version: c.version });
  const c1 = await card({ title: 'Login failure unclear' });
  await patch(c1, { status: '進行中' });
  const c2 = await card({ title: '拖曳上傳', ownerId: ai });
  await patch(c2, { status: '待確認', waitForId: me });
  const archived = await card({ title: 'Archived item' });
  await patch(archived, { status: '已封存' });
  const elsewhere = await card({ project: other, title: 'Other project task' });
  await ok(server, token, '/api/messages', 'POST', { project: PJ, requestId: 'crp_m', text: '測試訊息串。' });

  const messages = async () =>
    (await ok(server, token, `/api/messages?project=${encodeURIComponent(PJ)}&limit=100`)).items as {
      text: string;
    }[];
  const dms = async () => (await ok(server, token, `/api/dm?aiId=${ai}&after=0`)).items as { text: string }[];
  return { token, c1, c2, archived, elsewhere, messages, dms };
}

async function go(page: Page, server: Server, token: string, path: string, lang = 'zh') {
  await page.goto(`${server.url}/login`);
  await page.evaluate(l => localStorage.setItem('aigile-lang', l), lang);
  await tokenLogin(page, server, token, path);
}

const rows = (list: Locator) => list.locator('.card-pick-row');

async function openMessages(page: Page, server: Server, token: string, lang = 'zh') {
  await go(page, server, token, '/p/main/messages', lang);
  await expect(page.locator('#messages .msg').first()).toBeVisible();
}

test.describe('電腦 1280', () => {
  test.use({ viewport: { width: 1280, height: 860 } });

  test('群組輸入框：觸發、搜尋、Esc、無結果照常送出、插入卡號', async ({ page, server }) => {
    const s = await setup(server);
    await openMessages(page, server, s.token);
    const input = page.locator('#input');
    const list = page.locator('#mention-list');

    await input.fill('C#');
    await expect(list).toBeHidden();
    await input.fill('#');
    await expect(list).toBeVisible();
    await expect(rows(list).locator('.cid').filter({ hasText: s.c1.cardId })).toBeVisible();
    const ids = await rows(list).locator('.cid').allTextContents();
    expect(ids).not.toContain(s.archived.cardId);
    expect(ids).not.toContain(s.elsewhere.cardId);

    await input.fill('#MAIN');
    await expect(rows(list).locator('.cid mark').first()).toHaveText('MAIN');

    await input.fill('#xyz');
    await expect(list.locator('.card-pick-empty')).toBeVisible();
    await input.press('Escape');
    await expect(list).toBeHidden();
    await input.fill('#xyz123'); // 同一個 # 不再開
    await expect(list).toBeHidden();

    await input.fill('請看 #9999');
    await expect(list.locator('.card-pick-empty')).toBeVisible();
    await input.press('Enter'); // 無結果時照常送出
    await expect(list).toBeHidden();
    await expect.poll(async () => (await s.messages()).map(m => m.text)).toContain('請看 #9999');
    await expect(page.locator('#messages')).toContainText('請看 #9999');
    await expect(input).toHaveValue('');

    await input.fill('看 #');
    await expect.poll(() => rows(list).count()).toBeGreaterThanOrEqual(2);
    await input.press('ArrowDown');
    await input.press('Enter'); // 選第二張，不送出
    await expect(input).toHaveValue(/^看 MAIN-\d+ $/);
    await expect(list).toBeHidden();
    const sent = (await input.inputValue()).trim();
    const key = sent.split(/\s+/).pop()!;
    await page.locator('#send').click();
    await expect.poll(async () => (await s.messages()).map(m => m.text)).toContain(sent);

    await expect(page.locator(`#messages [data-cap="${key}"]`).first()).toBeVisible();
    const head = page.locator(`#messages .cg-head[data-cap="${key}"]`);
    if (await head.count()) await head.first().click();
    await expect(page.locator(`#messages .cap[data-cap="${key}"]`).first()).toBeVisible();
  });

  test('卡片四種輸入模式與交接兩欄', async ({ page, server }) => {
    const s = await setup(server);
    const id = s.c2.cardId;
    await go(page, server, s.token, '/p/main/work');
    await page.locator(`[data-card="${id}"]`).first().click();
    const drawer = page.locator('#card-drawer');
    await drawer.locator('.dcompose-open').click();
    await expect(drawer.locator('.dcompose [data-cmode]')).toHaveCount(4);
    expect(
      await drawer
        .locator('.dcompose [data-cmode]')
        .evaluateAll(tabs => tabs.map(t => t.getAttribute('data-cmode'))),
    ).toEqual(['reply', 'note', 'handover', 'back']);

    const fields = [
      ['reply', `[data-inl-text="k:${id}"]`],
      ['note', '#note-text'],
      ['handover', `[data-cdraft="h:${id}"]`],
      ['handover', `[data-cdraft="hn:${id}"]`],
      ['back', `[data-cdraft="r:${id}"]`],
    ] as const;
    for (const [mode, selector] of fields) {
      await drawer.locator(`[data-cmode="${mode}"]`).click();
      await expect(drawer.locator(`[data-cmode="${mode}"]`)).toHaveAttribute('aria-selected', 'true');
      const input = drawer.locator(selector);
      await input.fill('#');
      const list = drawer.locator('.mention-list:visible');
      await expect(rows(list).first(), mode).toBeVisible();
      // 自己這張不列
      await expect(rows(list).locator('.cid').filter({ hasText: id })).toHaveCount(0);
      await input.press('Enter');
      await expect(input, mode).toHaveValue(/^MAIN-\d+ $/);
      await expect(list).toHaveCount(0);
    }
    // Esc 只關選單，抽屜留著
    const input = drawer.locator(`[data-cdraft="r:${id}"]`);
    await input.fill('#');
    await expect(drawer.locator('.mention-list:visible')).toHaveCount(1);
    await input.press('Escape');
    await expect(drawer.locator('.mention-list:visible')).toHaveCount(0);
    await expect(input).toBeVisible();
    // 滑鼠點選也能插入
    await input.fill('請看 #');
    await rows(drawer.locator('.mention-list:visible')).first().click();
    await expect(input).toHaveValue(/^請看 MAIN-\d+ $/);
    await drawer.locator('[data-close-drawer]').first().click();
    await expect(page.locator('#drawer-title')).toBeHidden();
  });

  test('英文介面：標題、按鍵提示、狀態、無結果，私訊跨專案', async ({ page, server }) => {
    const s = await setup(server);
    await openMessages(page, server, s.token, 'en');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    const input = page.locator('#input');
    const list = page.locator('#mention-list');

    await input.fill('This is like #');
    await expect(list.locator('.mention-grp').first()).toHaveText(/^Recently updated cards · /);
    await expect(list.locator('.card-pick-tip')).toHaveText(
      '↑↓ to move · Enter to insert · Esc to close (type # as is)',
    );
    await expect(rows(list).first().locator('.cst')).toHaveText(
      /^(In progress|Done|To do|Blocked|In review|Archived)$/,
    );
    await input.fill('#xyz');
    await expect(list.locator('.card-pick-empty')).toContainText('No cards match “xyz”.');
    await expect(list.locator('.card-pick-empty')).toContainText('Press Esc to keep typing #xyz.');

    await page.locator('[data-dm-toggle]:visible').first().click();
    await page.locator('[data-dm-open]').first().click();
    const dm = page.locator('#dm-input');
    const dmList = page.locator('#dm-card-list');
    await dm.fill('#');
    await expect(dmList).toBeVisible();
    await expect(dmList.locator('.mention-grp').first()).toHaveText('Recently updated cards · your projects');
    await expect.poll(() => rows(dmList).locator('.ptag').count()).toBeGreaterThanOrEqual(2);
    await dm.fill('see #9999');
    await expect(dmList.locator('.card-pick-empty')).toBeVisible();
    await dm.press('Enter');
    await expect(dmList).toBeHidden();
    await expect.poll(async () => (await s.dms()).map(d => d.text)).toContain('see #9999');
    await expect(page.locator('#dm-list')).toContainText('see #9999');
    await page.locator('[data-dm-close]:visible').first().click();
    await expect(page.locator('#dm-input')).toBeHidden();
  });
});

test.describe('手機 375', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  test('不顯示按鍵提示、列高至少 44px', async ({ page, server }) => {
    const s = await setup(server);
    let releaseCards = () => {};
    const cardsPending = new Promise<void>(resolve => {
      releaseCards = resolve;
    });
    await page.route(
      url => url.pathname === '/api/cards',
      async route => {
        await cardsPending;
        await route.continue();
      },
    );
    const list = page.locator('#mention-list');
    try {
      await openMessages(page, server, s.token);
      await page.locator('#input').fill('#');
      await expect(list).toBeVisible();
      await expect(list.getByRole('status')).toHaveText('載入中…');
    } finally {
      releaseCards();
    }
    await expect(list.getByRole('option').first()).toBeVisible();
    await expect(page.locator('#input')).toHaveValue('#');
    await expect(list.locator('.card-pick-tip')).toBeHidden();
    const box = await rows(list).first().boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  });
});
