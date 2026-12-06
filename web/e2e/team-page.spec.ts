// 團隊頁（原 scripts/team-inactive-layout-ui-test.js 的團隊頁部分）＋「需要注意」對伺服器狀態
import { expect, type Locator, type Page } from '@playwright/test';
import { test, type Server } from './server';
import { noHScroll, ok, tokenLogin } from './settings-helpers';

const PJ = '預設專案';

async function seed(server: Server) {
  // 停用成員要密碼裝置登入並再驗證一次
  const password = 'fixture-user-password';
  await ok(server, null, '/api/join', 'POST', {
    name: '林小安',
    role: 'PO',
    username: 'lin.an',
    password,
    passwordAgain: password,
  });
  const owner = (await ok(server, null, '/api/auth/password', 'POST', { username: 'lin.an', password }))
    .token;
  await ok(server, owner, '/api/auth/reauth', 'POST', { password });
  const ai = async (name: string) => {
    const r = await ok(server, owner, '/api/my-ais', 'POST', {
      name,
      projects: [PJ],
      roleKey: 'PG',
      role: 'PG',
      duties: 'x',
      style: 'x',
      autonomy: 'x',
      mustConfirm: 'x',
      handoff: 'x',
    });
    return (r.participantId ?? r.id ?? r.participant.participantId) as string;
  };
  await ai('Worker-1');
  const busy = await ai('Worker-3');
  await ok(server, owner, '/api/cards', 'POST', {
    requestId: 'tm-busy',
    project: PJ,
    type: '工作',
    status: '進行中',
    title: '很長的工作標題用來看在做什麼欄位的起點',
    ownerId: busy,
  });
  return { owner, ai };
}

// 欄名第 2～4 個與每一列的狀態、在做什麼、最後出現左邊對齊
const layout = (page: Page) =>
  page.evaluate(() => {
    const box = document.querySelector('.project-team')!;
    const act = [...box.querySelectorAll(':scope > h3')].find(h =>
      /在用的成員|Active members/.test(h.textContent!),
    )!;
    const det = box.querySelector<HTMLDetailsElement>('details.inactive-members')!;
    const h = det.querySelector(':scope > summary h3')!;
    const style = (e: Element) => {
      const s = getComputedStyle(e);
      return [s.fontSize, s.fontWeight, s.color];
    };
    const cols = (e: Element | null) =>
      e ? [...e.children].map(c => Math.round(c.getBoundingClientRect().left)) : null;
    const inCols = det.querySelector(':scope > .team-columns');
    const sum = box.querySelector('.project-summary')!.getBoundingClientRect();
    const chip = box.querySelector('.project-summary [data-team-rank]')!.getBoundingClientRect();
    return {
      act: style(act),
      inactive: style(h),
      open: det.open,
      top: cols(box.querySelector(':scope > .team-columns'))!,
      in: cols(inCols),
      inShown: !!inCols && getComputedStyle(inCols).display !== 'none',
      inText: inCols?.textContent ?? '',
      rows: [...box.querySelectorAll<HTMLElement>('details.project-member')]
        .filter(d => d.offsetParent)
        .map(d => {
          const s = d.querySelector(':scope > summary')!;
          return [2, 3, 4].map(i => Math.round(s.children[i]!.getBoundingClientRect().left));
        }),
      gap: Math.round(sum.top - box.getBoundingClientRect().top),
      chipLeft: Math.round(chip.left - sum.left),
    };
  });

const visibleNames = (page: Page) => page.locator('.project-team .project-member .tm-name:visible');

test('團隊頁：沒在用的成員標題與欄位、狀態小標籤、搜尋、手機與英文', async ({ page, server }) => {
  test.setTimeout(60_000);
  const { owner } = await seed(server);
  const gone = (await ok(server, null, '/api/join', 'POST', { name: '停用的人', role: 'QA' })).participant
    .participantId;
  await ok(server, owner, `/api/participants/${gone}/projects`, 'PUT', { projects: [PJ] });
  await ok(server, owner, `/api/participants/${gone}/disable`, 'POST', {});
  await page.setViewportSize({ width: 1280, height: 860 });
  await tokenLogin(page, server, owner, '/p/main/team');

  const inactive = page.locator('details.inactive-members');
  await expect(inactive.locator('summary h3')).toHaveText('沒在用的成員 (1)');
  await expect(inactive.locator('summary .ui-chev')).toBeVisible();
  await expect(page.locator('.project-team > h3').filter({ hasText: '在用的成員' })).toHaveText(
    /^在用的成員 \(\d+\)$/,
  );
  let t = await layout(page);
  expect(t.inactive).toEqual(t.act);
  expect(t.open).toBe(false);
  expect(t.gap).toBeGreaterThanOrEqual(12);
  expect(t.chipLeft).toBeLessThanOrEqual(1);
  await expect(page.locator('.project-team [data-flt-toggle], #work-flt-drawer')).toHaveCount(0);

  const search = page.locator('#tb-page .tb-team-q, [data-testid="team-search"]').filter({ visible: true });
  await search.fill('worker-1');
  await expect(visibleNames(page)).toHaveText(['Worker-1']);
  await search.fill('');

  await expect(page.locator('.project-summary [data-team-rank]')).toContainText(['1 在做']);
  const working = page.locator('.project-summary [data-team-rank="2"]');
  await working.click();
  await expect(working).toHaveAttribute('aria-pressed', 'true');
  await expect(visibleNames(page)).toHaveText(['Worker-3']);
  await expect(inactive).toBeHidden();
  await working.click();
  await expect(inactive).toBeVisible();

  await inactive.locator(':scope > summary').click();
  t = await layout(page);
  expect(t.inShown).toBe(true);
  expect(t.inText).toBe('成員狀態在做什麼最後出現');
  expect(t.in).toEqual(t.top);
  expect(t.rows.length).toBeGreaterThanOrEqual(2);
  for (const row of t.rows) row.forEach((x, i) => expect(Math.abs(x - t.top[i + 1]!)).toBeLessThanOrEqual(1));

  await page.setViewportSize({ width: 375, height: 800 });
  t = await layout(page);
  expect(t.inShown).toBe(false);
  expect(t.inactive.slice(0, 2)).toEqual(t.act.slice(0, 2));
  expect(await noHScroll(page)).toBe(true);
  const searchLayout = await page.locator('.project-team .m-team-q:visible').evaluate(input => {
    const box = input.getBoundingClientRect();
    const header = input.closest('header')!.getBoundingClientRect();
    const summary = document.querySelector('.project-summary')!.getBoundingClientRect();
    return { room: header.width - box.width, gap: summary.top - box.bottom };
  });
  expect(Math.abs(searchLayout.room)).toBeLessThanOrEqual(1);
  expect(searchLayout.gap).toBeGreaterThanOrEqual(8);

  await page.setViewportSize({ width: 1280, height: 860 });
  await page.evaluate(() => localStorage.setItem('aigile-lang', 'en'));
  await page.reload();
  await expect(page.locator('details.inactive-members summary h3')).toHaveText(/Inactive members \(\d+\)/);
  await expect(page.locator('.project-team > h3').filter({ hasText: 'Active members' })).toHaveText(
    /^Active members \(\d+\)$/,
  );
  await inactive.locator(':scope > summary').click();
  const english = await layout(page);
  expect(english.inactive.slice(0, 2)).toEqual(english.act.slice(0, 2));
  expect(english.inText).toBe('MemberStatusWorking onLast seen');
});

async function expectAiFormLayout(form: Locator) {
  const role = form.locator('input[name=role]');
  const name = form.locator('input[name=name]');
  const avatar = form.locator('.avatar-row');
  const change = avatar.getByRole('button', { name: '更換', exact: true });
  await expect(role).toBeVisible();
  await expect(
    role.locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " two-col ")]'),
  ).toHaveCount(0);
  const [roleBox, nameBox, avatarBox, changeBox] = await Promise.all([
    role.boundingBox(),
    name.boundingBox(),
    avatar.boundingBox(),
    change.boundingBox(),
  ]);
  expect(Math.abs(roleBox!.width - nameBox!.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(avatarBox!.width - nameBox!.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(changeBox!.x + changeBox!.width - avatarBox!.x - avatarBox!.width)).toBeLessThanOrEqual(1);
}

test('AI role and avatar use the full form width on desktop and mobile', async ({ page, server }) => {
  test.setTimeout(60_000);
  const { owner } = await seed(server);
  await page.setViewportSize({ width: 1280, height: 860 });
  await tokenLogin(page, server, owner, '/my-ai');
  await page.locator('.ma-more, [data-testid=ai-more]').first().click();
  await page.getByText('編輯名稱、角色、專案', { exact: true }).click();
  const form = page.locator('#ai-form');
  await expectAiFormLayout(form);
  await page.setViewportSize({ width: 375, height: 800 });
  await expectAiFormLayout(form);
  expect(await noHScroll(page)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(server.url + '/my-ai');
  await page.getByRole('button', { name: /新增 AI/ }).click();
  await expectAiFormLayout(form);
});

test('團隊頁「需要注意」：卡住的卡與沒看的 @ 照伺服器狀態列出', async ({ page, server }) => {
  const { owner, ai } = await seed(server);
  await tokenLogin(page, server, owner, '/p/main/team');
  const alerts = page.locator('.project-alerts');
  await expect(alerts).toContainText('最近 7 天沒有人卡住。');

  const stuck = await ai('Worker-9');
  const card = await ok(server, owner, '/api/cards', 'POST', {
    requestId: 'tm-stuck',
    project: PJ,
    type: '工作',
    status: '受阻',
    title: '卡住的工作',
    ownerId: stuck,
    blockedReason: '等資料',
  });
  const state = await ok(server, owner, `/api/team-status?project=${encodeURIComponent(PJ)}`);
  const blocked = state.members.filter((m: { status?: { state: string } }) => m.status?.state === 'blocked');
  expect(blocked.map((m: { name: string }) => m.name)).toEqual(['Worker-9']);

  await page.reload();
  const row = alerts.locator('.team-alert.blocked');
  await expect(row).toContainText('Worker-9 · 卡住');
  await expect(row).toContainText(`${card.cardId} 卡住的工作`);
});
