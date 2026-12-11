// 工作總覽（舊版 public/ 與新版 dist/ 共跑）
// 分類、紀錄分頁、清單的篩選部分轉自 card-columns-ui-test、board-filter-ui-test；寫入一律問伺服器核對
import { expect, type Page } from '@playwright/test';
import { call, openApp, requestId, setup, sql } from './board-helpers';
import { test, type Server } from './server';

const PROJECT = '預設專案';
type Setup = Awaited<ReturnType<typeof setup>>;

async function card(
  server: Server,
  s: Setup,
  title: string,
  set: Record<string, string | null> = {},
  body: Record<string, unknown> = {},
) {
  const created = await call(server, s.token, '/api/cards', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    title,
    ownerId: s.aiId,
    ...body,
  });
  for (const [field, value] of Object.entries(set))
    sql(server, `UPDATE cards SET ${field} = ? WHERE title = ?`, value, title);
  return created.cardId as string;
}

const row = (page: Page, id: string) => page.locator(`.crows .crow[data-card="${id}"]`);
const chip = (page: Page, value: string) => page.locator(`.wchips [data-filter="${value}"]`);
const panel = (page: Page, tone: string) => page.locator(`.wpanel.${tone}`);

test('三塊摘要、分類、清單、紀錄分頁', async ({ page, server }) => {
  const s = await setup(server);
  const waiting = await card(server, s, '等我回的', { status: '進行中', wait_for_id: s.meId });
  const blocked = await card(server, s, '卡住的', { status: '受阻', blocker: '等廠商給帳號' });
  const todo = await card(server, s, '待整理的', { status: '待整理' });
  const done = await card(server, s, '驗收過的', {
    status: '已完成',
    done_by: s.aiId,
    done_at: new Date().toISOString(),
    verified_by: s.meId,
    verified_at: new Date().toISOString(),
  });
  const note = await card(server, s, '會議紀錄', {}, { type: '人類紀錄', ownerId: undefined });

  await openApp(page, server, '/p/main/work');
  await expect(page.locator('.wchips button')).toHaveText([
    /^未完成/,
    /^待處理1/,
    /^進行中1/,
    /^卡住1/,
    /^等確認0/,
    /^已完成（7 天）1/,
    /^已封存0/,
    /^備忘1/,
  ]);
  await expect(chip(page, 'open')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.crows [data-card]')).toHaveCount(3);
  await expect(row(page, note)).toHaveCount(0);
  await expect(row(page, waiting)).toHaveClass(/\bme\b/);
  await expect(row(page, todo)).toContainText('尚未整理下一步');
  await expect(row(page, blocked).locator('.cst')).toHaveText('卡住');

  await expect(panel(page, 'mine').locator('.wpanel-item')).toHaveText([/等我回的/]);
  await expect(panel(page, 'blocked').locator('.wpanel-item')).toContainText('等廠商給帳號');
  await expect(panel(page, 'done').locator('.wpanel-item')).toContainText('驗收過的');

  await chip(page, '已完成').click();
  await expect(page.locator('.crows [data-card]')).toHaveCount(1);
  await expect(row(page, done)).toBeVisible();

  await chip(page, '人類紀錄').click();
  await expect(page.locator('.crows [data-card]')).toHaveCount(1);
  await expect(row(page, note)).toBeVisible();
  await expect(page.locator('[data-ask-ai]')).toHaveText('請 AI 整理這 1 張');

  await chip(page, 'open').click();
  await row(page, waiting).click();
  await expect(page.locator('#card-drawer')).toContainText('等我回的');
});

test('超過三張「查看全部」；清單跟著篩選；搜尋一併找已封存', async ({ page, server }) => {
  const s = await setup(server);
  for (const n of [1, 2, 3, 4]) await card(server, s, `卡住 ${n}`, { status: '受阻', blocker: '等人' });
  await card(server, s, '進行中的', { status: '進行中' });
  const old = await card(server, s, '卡住很久前封存的', {
    status: '已封存',
    updated_at: '2026-11-01T00:00:00.000Z',
  });

  await openApp(page, server, '/p/main/work');
  await expect(panel(page, 'blocked').locator('.wpanel-item')).toHaveCount(3);
  await panel(page, 'blocked').locator('[data-filter="受阻"]').click();
  await expect(chip(page, '受阻')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.crows [data-card]')).toHaveCount(4);

  await chip(page, 'open').click();
  await page.locator('#card-q').fill('卡住');
  await expect(page.locator('.crows [data-card]')).toHaveCount(4);
  await expect(page.getByText('搜尋時一併找已封存')).toBeVisible();
  const group = page.locator('[data-arch-toggle]');
  await expect(group).toContainText('已封存 1');
  await expect(page.locator(`[data-card="${old}"]`)).toHaveCount(0);
  await group.click();
  await expect(page.locator(`.arch-group [data-card="${old}"]`)).toBeVisible();

  await page.locator('#card-q').fill('');
  await chip(page, '已封存').click();
  await expect(row(page, old)).toBeVisible();
  await expect(row(page, old).locator('.pill-tag')).toContainText('已封存 11/01');
});

test('「等確認」分類：驗收通過一張與整批', async ({ page, server }) => {
  const s = await setup(server);
  const done = { status: '已完成', done_by: s.aiId, done_at: new Date().toISOString() };
  const ids = [];
  for (const n of [1, 2, 3]) ids.push(await card(server, s, `做完 ${n}`, done));
  const get = (id: string) => call(server, s.token, `/api/cards/${id}`);

  await openApp(page, server, '/p/main/work');
  await chip(page, '待確認').click();
  await expect(page.locator('.crows-done .crow-line')).toHaveCount(3);
  await page.locator(`.crow-line [data-done-ok="${ids[0]}"]`).click();
  await expect(page.locator('.crows-done .crow-line')).toHaveCount(2);
  await expect(page.locator('#card-drawer')).toHaveCount(0);
  expect((await get(ids[0]!)).verified).toBeTruthy();

  await page.locator(`.crow-line [data-done-check="${ids[1]}"]`).check();
  await expect(page.locator('[data-done-batch]')).toHaveText('驗收通過（1）');
  await page.locator('[data-done-batch]').click();
  await page.locator('.confirm-root .btn.primary, .confirm-root .btn.danger').click();
  await expect(page.locator('.crows-done .crow-line')).toHaveCount(1);
  expect((await get(ids[1]!)).verified).toBeTruthy();
  expect((await get(ids[2]!)).verified).toBeFalsy();
});

test('決策卡與 AI 建議直接在總覽處理（建議不提供批次）', async ({ page, server }) => {
  const s = await setup(server);
  const decision = await call(server, s.ai, '/api/cards', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    type: '決策',
    title: '要不要上線',
    question: '這版要現在上線嗎？',
    options: ['上線', '先不要'],
    deciderId: s.meId,
  });
  const suggestion = await call(server, s.ai, '/api/suggestions', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    kind: 'create',
    title: '建議甲',
    ownerId: s.meId,
    why: '缺這張',
  });

  await openApp(page, server, '/p/main/work');
  const sugg = page.locator(`[data-sugg-row="${suggestion.suggestionId}"]`);
  await expect(sugg).toBeVisible();
  await expect(page.locator('[data-sugg-check]')).toHaveCount(0);
  await expect(page.locator('[data-batch]')).toHaveCount(0);
  await page.locator(`[data-sugg-apply="${suggestion.suggestionId}"]`).click();
  await expect(sugg).toHaveCount(0);

  const dcard = page.locator(`[data-dcard="${decision.cardId}"]`);
  await expect(dcard.locator('.dbox')).toContainText('建議方案');
  await dcard
    .getByRole('button', { name: /上線」/ })
    .first()
    .click();
  await expect(dcard).toHaveCount(0);
  expect((await call(server, s.token, `/api/cards/${decision.cardId}`)).decision.result).toBe('上線');
  const titles = (await call(server, s.token, '/api/cards?limit=50')).items.map(
    (c: { title: string }) => c.title,
  );
  expect(titles).toContain('建議甲');
});

test('AI 建議「編輯後採用」：帶入內容，改過的存到伺服器（總覽與收件匣）', async ({ page, server }) => {
  const s = await setup(server);
  // 建議的負責人用另一隻 AI：舊版的負責人清單沒列跨專案角色的管理者（見舊版 bug 清單）
  const other = await call(server, s.token, '/api/my-ais', 'POST', {
    projects: [PROJECT],
    roleKey: 'PG',
    role: 'PG',
    name: '另一隻助手',
    duties: 'x',
    style: 'x',
    autonomy: 'x',
    mustConfirm: 'x',
    handoff: 'x',
  });
  const suggest = async (title: string) =>
    (
      await call(server, s.ai, '/api/suggestions', 'POST', {
        requestId: requestId(),
        project: PROJECT,
        kind: 'create',
        title,
        ownerId: other.participantId,
        next: '先問清楚',
        why: '缺這張',
      })
    ).suggestionId as string;
  const cards = async () =>
    (await call(server, s.token, '/api/cards?limit=50')).items as {
      title: string;
      next?: string;
      owner?: { participantId: string };
    }[];

  const first = await suggest('建議甲');
  await openApp(page, server, '/p/main/work');
  await page.locator(`[data-sugg-edit="${first}"]`).click();
  const form = page.locator('#card-new-form');
  await expect(form.locator('[name="title"]')).toHaveValue('建議甲');
  await expect(page.locator('.warn-box')).toContainText('缺這張');
  await form.locator('[name="title"]').fill('改過的甲');
  await page.locator('button[type="submit"][form="card-new-form"]').click();
  await expect(page.locator(`[data-sugg-row="${first}"]`)).toHaveCount(0);
  const made = (await cards()).find(c => c.title === '改過的甲');
  expect(made?.next).toBe('先問清楚');
  expect(made?.owner?.participantId).toBe(other.participantId);

  const second = await suggest('建議乙');
  await page.goto(`${server.url}/p/main/inbox`);
  await page.locator(`[data-response-item="suggestion:${second}"] .attention-question`).click();
  await page.locator(`[data-sugg-edit="${second}"]`).click();
  await expect(form.locator('[name="title"]')).toHaveValue('建議乙');
  await page.locator('button[type="submit"][form="card-new-form"]').click();
  await expect(page.locator(`[data-sugg-row="${second}"]`)).toHaveCount(0);
  expect((await cards()).map(c => c.title)).toContain('建議乙');
});

test('英文空狀態', async ({ page, server }) => {
  await setup(server);
  await openApp(page, server, '/p/main/work', 'en');
  await expect(page.locator('.wchips button').first()).toHaveText(/^Open/);
  await expect(panel(page, 'blocked')).toContainText('No blocked cards.');
  await expect(page.locator('.crows')).toContainText('No matching cards');
});

// 舊版 bug（React 版修好）：建議的負責人是跨專案角色的管理者時，舊版清單沒列他，欄位靜靜變成「未指派」
test('AI 建議「編輯後採用」：建議的負責人是管理者也帶得進、不會掉', async ({ page, server }) => {
  test.skip(process.env.WEB !== 'react', '舊版 bug 不修');
  const s = await setup(server);
  const { suggestionId } = await call(server, s.ai, '/api/suggestions', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    kind: 'create',
    title: '建議給管理者',
    ownerId: s.meId,
    why: '缺這張',
  });
  await openApp(page, server, '/p/main/work');
  await page.locator(`[data-sugg-edit="${suggestionId}"]`).click();
  const form = page.locator('#card-new-form');
  await expect(form.getByRole('button', { name: /^負責人/ })).toHaveAttribute('data-value', s.meId);
  await expect(form.getByRole('button', { name: /^負責人/ })).not.toContainText('未指派');
  await page.locator('button[type="submit"][form="card-new-form"]').click();
  await expect(page.locator(`[data-sugg-row="${suggestionId}"]`)).toHaveCount(0);
  const made = (await call(server, s.token, '/api/cards?limit=50')).items.find(
    (c: { title: string }) => c.title === '建議給管理者',
  );
  expect(made?.owner?.participantId).toBe(s.meId);
});
