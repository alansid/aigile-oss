// 原 scripts/role-proposal-ui-test.js：私訊的角色提案是精簡卡＋彈窗（舊版 public/ 與新版 dist/ 共跑）
import { expect, type Locator, type Page } from '@playwright/test';
import { test, type Server } from './server';
import { ok, tokenLogin, noHScroll } from './settings-helpers';
import { aiToken } from './skill-helpers';

const PJ = encodeURIComponent('預設專案');
const DEF = {
  role: '測試與發布',
  key: 'REL',
  // 用換行分成 5 行：「超過 3 行」不會因為各系統中文字型寬度不同而改變
  duties:
    '把審查通過、負責人已同意提交的 PG 版本合進整合分支（平台版、開源版各一條）。\n跑完整套測試，整理成可以部署的版本，再照規矩請負責人同意部署。\n合併前先確認差異指紋跟審查通過的一致，合併後在整合版上補跑相關的單支測試。\n全套測試失敗時先找出是哪一張卡造成的，交回原作者修，不自己動別人的程式。\n每次部署後追蹤線上版本號，確認畫面與 API 都正常才回報完成。',
  style: '回報一律寫結果：綠／紅、卡在哪、要誰做什麼。附完整 40 碼 SHA、測試通過數、跑的時間。',
  autonomy: '合併已同意提交的 commit 到整合分支、跑全套與單支測試。',
  mustConfirm: '推送 GitHub、部署平台、正式庫遷移：每次都要負責人在本機明確同意。',
  handoff: '部署完成：線上版本號、套用的遷移、包含哪些卡回報群組。',
};
const LABELS = ['主要職責', '溝通風格', '可自主處理', '要先問人', '完成與交接'];

/** 劉（管理員）和陳（一般成員）各有一隻 PG AI，私訊打開 */
async function setup(server: Server) {
  const liu = await ok(server, null, '/api/join', 'POST', { name: '劉昱志', role: 'PO' });
  const chen = await ok(server, null, '/api/join', 'POST', { name: '陳小明', role: 'PG' });
  const projects = { projects: ['預設專案'] };
  await ok(
    server,
    liu.token,
    `/api/participants/${chen.participant.participantId}/projects`,
    'PUT',
    projects,
  );
  const makeAi = async (token: string, name: string) => {
    const x = 'x';
    const made = await ok(server, token, '/api/my-ais', 'POST', {
      ...projects,
      ...{ roleKey: 'PG', role: 'PG', name, duties: x, style: x, autonomy: x, mustConfirm: x, handoff: x },
    });
    return { id: made.participantId as string, token: aiToken(server, made.participantId) };
  };
  const pgL = await makeAi(liu.token, '劉的PG');
  const pgC = await makeAi(chen.token, '陳的PG');
  await ok(server, liu.token, `/api/projects/${PJ}/dm`, 'PUT', { on: true });
  const propose = async (ai: typeof pgL, body: Record<string, string>, requestId: string) => {
    const made = await ok(server, ai.token, '/api/role-proposals', 'POST', {
      project: '預設專案',
      ...DEF,
      ...body,
      requestId,
    });
    return made.proposalId as string;
  };
  return { liu: liu.token as string, chen: chen.token as string, pgL, pgC, propose };
}

async function openChat(page: Page, server: Server, token: string, aiId: string) {
  await tokenLogin(page, server, token, '/p/main/messages');
  const list = page.locator('#dm-list .rp-card').first();
  const row = page.locator(`#dm-panel [data-dm-open="${aiId}"]`);
  const toggle = page.locator('[data-dm-toggle]:visible').first();
  await expect(toggle).toBeVisible();
  if (!(await page.locator('#dm-panel').isVisible())) await toggle.click(); // 舊版面板開關會記住
  await expect(row.or(list).first()).toBeVisible();
  if (await row.isVisible()) await row.click();
  await expect(list).toBeVisible();
}

const card = (page: Page, id: string) => page.locator(`#dm-list [data-rp-card="${id}"]`);
const dialog = (page: Page) => page.locator('[role="dialog"][data-rp-card]');
const field = (modal: Locator, name: string) => modal.locator(`textarea[data-rp-f="${name}"]`);
const text = async (locator: Locator) => (await locator.innerText()).replace(/\s+/g, ' ').trim();
const expectText = (locator: Locator, want: RegExp | string) => {
  const poll = expect.poll(() => text(locator));
  return typeof want === 'string' ? poll.toBe(want) : poll.toMatch(want);
};
const fits = (locator: Locator, slack = 2) =>
  locator.evaluateAll((els, s) => els.every(el => el.scrollHeight <= el.clientHeight + s), slack);
/** 名稱、代碼的左右邊跟下面五段對齊：[代碼右緣差, 名稱左緣差, 名稱右緣差] */
const edges = (modal: Locator) =>
  modal.evaluate(m => {
    const rect = (s: string) => m.querySelector(s)!.getBoundingClientRect();
    const area = rect('textarea');
    const key = rect('input[data-rp-f="key"]');
    const role = rect('input[data-rp-f="role"]');
    return [key.right - area.right, role.left - area.left, role.right - area.right].map(Math.round);
  });
const labelBoxes = (modal: Locator) =>
  modal.locator('.rp-nk label').evaluateAll(els => els.map(el => el.getBoundingClientRect().toJSON()));
const proposalOf = async (server: Server, token: string, aiId: string, id: string) => {
  const dm = await ok(server, token, `/api/dm?aiId=${aiId}&after=0&limit=100`);
  return dm.items.find((d: { roleProposal?: { proposalId: string } }) => d.roleProposal?.proposalId === id)
    ?.roleProposal;
};
const rolesOf = async (server: Server, token: string) => {
  const res = await ok(server, token, '/api/projects');
  return res.items.find((p: { id: string }) => p.id === '預設專案').roles as {
    key: string;
    style: string;
    duties: string;
  }[];
};

test('角色提案：精簡卡、彈窗、修改、建立、代碼衝突、375、沒權限', async ({ page, server }) => {
  test.setTimeout(120_000);
  const s = await setup(server);
  const P0 = await s.propose(s.pgL, { key: 'PG', role: '衝突角色' }, 'p0'); // 跟內建代碼衝突
  // 375 用、按「不要」。3 行，最後一行英文 1280 放得下、375 會折行
  const P2 = await s.propose(
    s.pgL,
    {
      key: 'CHK',
      role: '品質把關',
      style:
        '回報一律寫結果。\n同一件事一天內只回報一次。\nGreen or red, where it is stuck, who acts next, the full SHA and test count.',
    },
    'p2',
  );
  const P1 = await s.propose(s.pgL, {}, 'p1'); // 主要那張
  const PC = await s.propose(s.pgC, { key: 'DOC', role: '文件整理' }, 'pc'); // 一般成員收到的
  await page.setViewportSize({ width: 1280, height: 900 });
  const M = dialog(page);

  // 1. 精簡卡
  await openChat(page, server, s.liu, s.pgL.id);
  const c1 = card(page, P1);
  await expectText(c1, /^角色提案 · 只用在「[^」]+」 測試與發布 REL 把審查通過/);
  await expectText(
    c1,
    /主要職責 溝通風格 可自主處理 要先問人 完成與交接 打開提案 不要 \d+\/\d+ \d\d:\d\d 前有效$/,
  );
  await expect(page.locator('#dm-list input, #dm-list textarea')).toHaveCount(0);
  expect(await c1.locator('.rp-sum').evaluate(el => el.scrollHeight > el.clientHeight + 2)).toBe(true);

  // 2. 打開提案：唯讀全文、截斷與展開
  const head1 = await text(c1.locator('.rp-head'));
  await c1.locator('[data-rp-open]').click();
  await expectText(M.locator('.rp-kicker'), head1);
  await expectText(M.locator('h2'), '測試與發布 REL');
  await expect.poll(() => M.evaluate(el => el.getBoundingClientRect().width)).toBe(640);
  await expect(M.locator('.rp-lab')).toHaveText(LABELS);
  await expect(M.locator('input, textarea')).toHaveCount(0);
  await expect(M.locator('[data-rp-more]:visible')).toHaveCount(1);
  const moreDuties = M.locator('[data-rp-more="duties"]');
  await expect(moreDuties).toBeVisible();
  await expect(M.locator('[data-rp-all]')).toBeVisible();
  await expectText(M.locator('.modal-foot'), /^建立角色 不要 \S+ \S+ 前有效$/);
  await moreDuties.click();
  await expect(moreDuties).toHaveText('收起 ▴');
  expect(await fits(M.locator('[data-rp-txt="duties"]'), 1)).toBe(true);
  await expect(M.locator('[data-rp-all]')).toBeHidden(); // 都展開了
  await moreDuties.click();
  await M.locator('[data-rp-all]').click();
  await expect(moreDuties).toHaveText('收起 ▴');

  // 3. 修改：表單、長高、藍點、關之前先問、取消修改
  await M.locator('[data-rp-edit]').click();
  await expect(M.locator('input[data-rp-f="role"]')).toBeFocused();
  await expect(M.locator('.modal-head input')).toHaveCount(2);
  await expect(M.locator('input[data-rp-f="role"]')).toHaveValue('測試與發布');
  await expect(M.locator('input[data-rp-f="key"]')).toHaveValue('REL');
  const [first, second] = await labelBoxes(M);
  expect(first.top).toBe(second.top); // 一排兩格
  await expect.poll(async () => (await edges(M)).slice(0, 2)).toEqual([0, 0]);
  expect(await fits(M.locator('textarea'))).toBe(true);
  await expectText(M.locator('.modal-foot'), /^建立角色 取消修改 .+ 前有效$/);
  const autonomy = field(M, 'autonomy');
  const height = await autonomy.evaluate((el: HTMLElement) => el.offsetHeight);
  await autonomy.fill(
    DEF.autonomy + '\n另外：每週一整理上週部署紀錄。\n遇到 CI 紅燈最優先處理，修好才排下一批。',
  );
  await expect.poll(() => autonomy.evaluate((el: HTMLElement) => el.offsetHeight)).toBeGreaterThan(height);
  expect(await fits(M.locator('textarea'))).toBe(true);
  const autonomyRow = M.locator('label.rp-sec', { has: page.locator('[data-rp-f="autonomy"]') });
  await expect(autonomyRow.locator('.rp-dot')).toHaveCount(1);
  await expect(M.locator('.rp-dot')).toHaveCount(1);
  await expect(autonomyRow.locator('.rp-cnt')).toHaveText(/^\d+\/1000$/);
  await page.keyboard.press('Escape');
  const confirm = page.locator('.confirm-root');
  await expect(confirm).toContainText('要放棄修改嗎？');
  await confirm.locator('.modal-foot [data-close]').click(); // 繼續修改
  await expect(confirm).toHaveCount(0);
  await expect(autonomy).toHaveValue(/每週一整理/);
  await M.locator('[data-rp-cancel]').click();
  await expect(M.locator('textarea')).toHaveCount(0);
  await expect(M.locator('[data-rp-txt="autonomy"]')).toHaveText(DEF.autonomy);
  await page.keyboard.press('Escape'); // 沒改：直接關
  await expect(M).toHaveCount(0);

  // 4. 修改後建立
  await c1.locator('[data-rp-open]').click();
  await M.locator('[data-rp-edit]').click();
  await field(M, 'style').fill('只寫結果與下一步。');
  await M.locator('[data-rp-create]').click();
  await expect(M).toHaveCount(0);
  await expectText(c1, /^✓ 已建立「測試與發布」（REL） 看內容 ▾$/);
  const rel = (await rolesOf(server, s.liu)).find(d => d.key === 'REL');
  expect(rel).toMatchObject({ style: '只寫結果與下一步。', duties: DEF.duties });
  expect((await proposalOf(server, s.liu, s.pgL.id, P1)).status).toBe('created');
  await c1.locator('[data-rp-open]').click();
  await expectText(M.locator('.modal-foot'), /✓ 已建立「測試與發布」（REL）/);
  await expect(M.locator('[data-rp-edit], [data-rp-create], [data-rp-skip]')).toHaveCount(0);
  await expect(M.locator('[data-rp-txt="style"]')).toHaveText('只寫結果與下一步。');
  await page.keyboard.press('Escape');
  await expect(M).toHaveCount(0);

  // 5. 代碼衝突：直接進修改；照原樣送出被伺服器擋下，仍停在修改、游標在代碼
  await card(page, P0).locator('[data-rp-open]').click();
  await expect(M.locator('.rp-conflict')).toContainText('代碼 PG 已經有角色在用');
  await expect(M.locator('input[data-rp-f="key"]')).toBeFocused();
  await M.locator('[data-rp-create]').click();
  await expect(page.locator('body')).toContainText('代碼 PG 已經有角色在用，請換一個');
  await expect(M.locator('input[data-rp-f="key"]')).toBeFocused();
  expect((await proposalOf(server, s.liu, s.pgL.id, P0)).status).toBe('pending');
  await page.keyboard.press('Escape'); // 沒改：直接關
  await expect(M).toHaveCount(0);

  // 7. 開著彈窗從 1280 縮到 375：段落變長要出現「展開」，已展開的段保持展開
  await card(page, P2).locator('[data-rp-open]').click();
  await moreDuties.click();
  const moreStyle = M.locator('[data-rp-more="style"]');
  await expect(moreStyle).toBeHidden();
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(moreStyle).toBeVisible();
  await expect(moreStyle).toHaveText('展開 ▾');
  await expect(moreDuties).toHaveText('收起 ▴');
  await expect(M.locator('[data-rp-all]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(M).toHaveCount(0);
  const c2 = card(page, P2);
  await c2.scrollIntoViewIfNeeded();
  expect(await noHScroll(page)).toBe(true);
  await c2.locator('[data-rp-open]').click();
  await expect
    .poll(() =>
      M.evaluate(el => {
        const r = el.getBoundingClientRect();
        return [r.left, r.top, r.width, r.height];
      }),
    )
    .toEqual([0, 0, 375, 812]);
  await expect(M.locator('[data-rp-edit]')).toBeVisible(); // 375 先唯讀
  await M.locator('[data-rp-edit]').click();
  const [top, below] = await labelBoxes(M);
  expect(below.top).toBeGreaterThan(top.bottom - 1); // 上下兩格
  await expect.poll(() => edges(M)).toEqual([0, 0, 0]);
  expect(await M.evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(375);
  await M.locator('[data-rp-cancel]').click();
  await M.locator('[data-rp-skip]').click();
  await expect(M).toHaveCount(0);
  await expectText(c2, /^已略過 · 角色提案「品質把關」 看內容 ▾$/);
  expect((await proposalOf(server, s.liu, s.pgL.id, P2)).status).toBe('skipped');
  await page.setViewportSize({ width: 1280, height: 900 });

  // 卡片上的「不要」
  await card(page, P0).locator('[data-rp-skip]').click();
  await expectText(card(page, P0), /^已略過 · 角色提案「衝突角色」 看內容 ▾$/);
  expect((await proposalOf(server, s.liu, s.pgL.id, P0)).status).toBe('skipped');

  // 6. 沒權限的人
  await openChat(page, server, s.chen, s.pgC.id);
  await expectText(card(page, PC), /打開提案 不要/);
  await card(page, PC).locator('[data-rp-open]').click();
  await expectText(M.locator('.modal-foot'), /^只有「[^」]+」的負責人／管理員能按「建立角色」 不要$/);
  await expect(M.locator('[data-rp-edit], [data-rp-create]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(M).toHaveCount(0);

  // 8. 英文：卡片、彈窗、修改、放棄修改都沒有漏翻
  const P3 = await s.propose(s.pgL, { key: 'OPS', role: '維運整理' }, 'p3');
  const written = [...Object.values(DEF).flatMap(v => v.split('\n')), '維運整理', '預設專案'];
  const untranslated = async () =>
    (await M.innerText()).split('\n').filter(l => /[一-鿿]/.test(l) && !written.some(v => l.includes(v)));
  await page.evaluate(() => localStorage.setItem('aigile-lang', 'en'));
  await openChat(page, server, s.liu, s.pgL.id);
  const c3 = card(page, P3);
  await expectText(
    c3,
    /^Role proposal · only for "[^"]+" 維運整理 OPS .+ Main responsibilities Communication style .+ Open proposal Dismiss Valid until \S+ \d\d:\d\d$/,
  );
  await expectText(c1, /^✓ Created “測試與發布” \(REL\) View ▾$/);
  await expectText(card(page, P2), /^Dismissed · role proposal “品質把關” View ▾$/);
  await c3.locator('[data-rp-open]').click();
  await expect(M.locator('[data-rp-edit]')).toBeVisible();
  await expect(M.locator('[data-rp-all]')).toBeVisible();
  await expectText(M, /Expand all.*✎ Edit.*More ▾.*Create role.*Dismiss.*Valid until/);
  await expect.poll(untranslated).toEqual([]);
  await M.locator('[data-rp-edit]').click();
  await field(M, 'style').fill('只寫結果。');
  written.push('只寫結果。');
  await expectText(M, /Name.*Code · 2–4 letters.*Create role.*Cancel edit/);
  await expect.poll(untranslated).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(confirm).toContainText('Discard your edits?');
  await expect(confirm).toContainText('Discard edits');
  await confirm.locator('[data-ok]').click();
  await expect(M).toHaveCount(0);
  await page.setViewportSize({ width: 375, height: 812 });
  await c3.scrollIntoViewIfNeeded();
  expect(await noHScroll(page)).toBe(true);
  await c3.locator('[data-rp-open]').click();
  await expect(M.locator('[data-rp-txt="style"]')).toHaveText(DEF.style); // 放棄修改後回原文
  expect(await M.evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(375);
});
