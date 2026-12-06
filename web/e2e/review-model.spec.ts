// 原 scripts/review-model-ui-test.js 的 A（專案設定 › 審查：三段、選作者看誰可以審、儲存寫紀錄）、D（團隊頁 AI 詳情）與其英文
// 沒搬（舊測試保留）：B 卡片審查欄的工具與模型、規則說明、歷次紀錄，及其英文（features/card，React 還沒有）
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, type Page } from '@playwright/test';
import { react, test, type Server } from './server';
import { noHScroll, ok, request, tokenLogin } from './settings-helpers';

const OPUS = 'claude-opus-5-5';
const SONNET = 'claude-sonnet-5-5';
const GPT = 'gpt-5.1-codex';

/** 接入工具平常由技能同步回報，這裡直接寫進測試用資料庫 */
function seedTool(server: Server, aiId: string, tool: string) {
  const db = new DatabaseSync(path.join(server.dataDir, 'switch.db'));
  try {
    db.prepare('INSERT INTO skill_syncs (ai_id, tool) VALUES (?, ?)').run(aiId, tool);
  } finally {
    db.close();
  }
}

const squash = (text: string) => text.replace(/\s+/g, ' ').trim();
const candidates = async (page: Page) =>
  (
    await page
      .locator('.rv-cands li')
      .evaluateAll(list =>
        list.map(
          li =>
            (li.classList.contains('rv-no') ? '✗ ' : '✓ ') +
            (li as HTMLElement).innerText.replace(/[✅⛔]/g, ''),
        ),
      )
  ).map(squash);

async function pickAuthor(page: Page, id: string) {
  if (!react) return void (await page.locator('select[data-rv-author]').selectOption(id, { force: true }));
  await page.getByTestId('rv-author').click();
  await page.locator(`.ui-sel-pop .ui-sel-opt[data-value="${id}"]`).click();
}

test('審查設定與團隊頁的工具・模型：三段、選作者試算、儲存紀錄、窄版與英文', async ({ page, server }) => {
  const join = (name: string, role: string) => ok(server, null, '/api/join', 'POST', { name, role });
  const liu = (await join('劉昱志', 'PO')).token;
  const hua = await join('小華', 'PG');
  await ok(server, liu, `/api/participants/${hua.participant.participantId}/projects`, 'PUT', {
    projects: ['預設專案'],
  });
  const makeAi = async (s: Server, owner: string, name: string, tool: string, model: string | null) => {
    const ai = await ok(s, owner, '/api/my-ais', 'POST', {
      projects: ['預設專案'],
      roleKey: 'PG',
      role: '程式開發',
      name,
      duties: 'x',
      style: 'x',
      autonomy: 'x',
      mustConfirm: 'x',
      handoff: 'x',
    });
    seedTool(s, ai.participantId, tool);
    if (model) expect((await request(s, ai.token, '/api/me/model', 'PUT', { model })).status).toBe(200);
    return ai as { participantId: string; token: string };
  };
  const pg = await makeAi(server, liu, '示範PG', 'claude', OPUS);
  await makeAi(server, liu, '示範PG2', 'claude', OPUS);
  await makeAi(server, liu, '示範PO', 'claude', SONNET);
  const codex = await makeAi(server, hua.token, '示範Codex', 'codex', GPT);
  const ag = await makeAi(server, hua.token, '示範AG', 'antigravity', null);
  const settingsApi = `/api/projects/${encodeURIComponent('預設專案')}/review-settings`;
  await ok(server, liu, settingsApi, 'PUT', { cards: 'code' });
  const differ = (name: string) => page.locator(`[data-rv-set="differ"][data-v='"${name}"']`);
  const row = (label: string) =>
    page.locator('.rv-row', { has: page.locator('.rv-row-l b', { hasText: new RegExp(`^${label}$`) }) });
  const openSettings = async () => {
    await tokenLogin(page, server, liu, '/p/main/settings/review');
    await expect(page.locator('.rv-differ').first()).toBeVisible();
  };

  // A 專案設定 › 審查
  for (const [width, height] of [
    [1280, 900],
    [375, 812],
  ] as const) {
    await page.setViewportSize({ width, height });
    await openSettings();
    expect(squash(await row('審查者要跟作者不同').innerText())).toBe(
      '審查者要跟作者不同 不限 不是作者就好（預設） 不同模型 同一家也可以，新舊版本算不同 不同家 例如 Claude 寫、Codex 審',
    );
    for (const [name, checked] of [
      ['any', 'true'],
      ['model', 'false'],
      ['vendor', 'false'],
    ] as const) {
      await expect(differ(name)).toHaveAttribute('role', 'radio');
      await expect(differ(name)).toHaveAttribute('aria-checked', checked);
    }
    await expect(page.locator('.rv-author')).toHaveCount(0);
    await page.locator('[data-rv-eligible-fold] summary').click();
    const fold = page.locator('[data-rv-eligible-fold]');
    for (const chip of [
      `示範PO AI · Claude · ${SONNET}`,
      `示範Codex AI · Codex · ${GPT}`,
      '示範AG AI · Antigravity · 模型不明',
      '小華 人',
    ])
      await expect(fold).toContainText(chip);
    await expect(page.locator('.rv-chip', { hasText: '示範AG' }).locator('.rv-tag')).toHaveClass(
      'rv-tag unk',
    );
    expect(await noHScroll(page), `${width} 不限`).toBe(true);

    await differ('model').click();
    await expect(page.locator('.rv-author')).toContainText(`示範Codex · AI · Codex · ${GPT}`);
    await pickAuthor(page, pg.participantId);
    await expect
      .poll(() => candidates(page))
      .toEqual([
        '✓ 示範AG AI · Antigravity · 模型不明 模型不明，當作不一樣',
        `✓ 示範Codex AI · Codex · ${GPT} 可以`,
        `✗ 示範PG2 AI · Claude · ${OPUS} 同一個模型`,
        `✓ 示範PO AI · Claude · ${SONNET} 可以`,
        '✓ 小華 人 人一律可以',
        '✓ 劉昱志 人 人一律可以',
      ]);
    await expect(page.locator('.rv-cands .rv-no s').first()).toBeVisible();
    expect(await noHScroll(page), `${width} 不同模型`).toBe(true);

    await differ('vendor').click();
    await expect
      .poll(() => candidates(page))
      .toEqual([
        '✓ 示範AG AI · Antigravity · 模型不明 模型不明，當作不一樣',
        `✓ 示範Codex AI · Codex · ${GPT} 可以`,
        `✗ 示範PG2 AI · Claude · ${OPUS} 同一家`,
        `✗ 示範PO AI · Claude · ${SONNET} 同一家`,
        '✓ 小華 人 人一律可以',
        '✓ 劉昱志 人 人一律可以',
      ]);
    expect(await noHScroll(page), `${width} 不同家`).toBe(true);
  }
  await page.locator('[data-settings-save]').click();
  const saved = () => ok(server, liu, settingsApi);
  await expect.poll(async () => (await saved()).settings.differ).toBe('vendor');
  expect((await saved()).log[0].text).toBe('審查者要多不一樣：不限 → 不同家');

  // D 團隊頁：讓 Codex 審一張卡，詳情要寫「審查時回報」
  const card = (
    await ok(server, pg.token, '/api/cards', 'POST', {
      project: '預設專案',
      title: '報價單匯出加上幣別欄',
      ownerId: pg.participantId,
      requestId: 'rvm-1',
    })
  ).cardId;
  const version = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
  await ok(server, pg.token, `/api/cards/${card}/review-request`, 'POST', {
    version,
    note: '匯出多一欄幣別；測試全過。',
    model: OPUS,
    reviewerId: codex.participantId,
  });
  await ok(server, codex.token, `/api/cards/${card}/review`, 'POST', {
    version,
    result: 'pass',
    model: GPT,
    comment: '可以。',
  });
  const member = (id: string) => page.locator(`.project-member[data-tm-id="${id}"]`);
  const openTeam = async () => {
    await tokenLogin(page, server, liu, '/p/main/team');
    await expect(member(codex.participantId)).toBeVisible();
  };
  const expand = async (id: string) => {
    await member(id).locator('summary').click();
    return member(id).locator('section');
  };
  for (const [width, height] of [
    [1280, 900],
    [375, 812],
  ] as const) {
    await page.setViewportSize({ width, height });
    await openTeam();
    await expect(member(codex.participantId).locator('summary')).not.toContainText(GPT);
    await expect(await expand(codex.participantId)).toContainText(
      new RegExp(`工具・模型：Codex · ${GPT}\\s*（\\d+/\\d+ \\d+:\\d+ 審查時回報）`),
    );
    const unknown = await expand(ag.participantId);
    await expect(unknown).toContainText(
      /工具・模型：Antigravity · 模型不明\s*這隻 AI 還沒回報模型，更新接入後會自動帶上。/,
    );
    await expect(unknown.locator('.rv-tag.unk')).toHaveText('模型不明');
    expect(await noHScroll(page), `${width} 團隊頁`).toBe(true);
  }

  // 英文
  await page.setViewportSize({ width: 1280, height: 900 });
  await ok(server, liu, settingsApi, 'PUT', { differ: 'model' });
  await page.evaluate(() => localStorage.setItem('aigile-lang', 'en'));
  await openSettings();
  await expect
    .poll(async () => squash(await row('Reviewer must differ from the author').innerText()))
    .toBe(
      'Reviewer must differ from the author Any Anyone but the author (default) Different model Same vendor OK; versions count as different Different vendor e.g. Claude writes, Codex reviews',
    );
  await expect(page.locator('[data-rv-set="notOwner"]')).toHaveAttribute('role', 'switch');
  await page.locator('[data-rv-eligible-fold] summary').click();
  await pickAuthor(page, pg.participantId);
  await expect.poll(async () => (await candidates(page)).join('｜')).toContain('Same model');
  const english = (await candidates(page)).join('｜');
  for (const line of [
    `✗ 示範PG2 AI · Claude · ${OPUS} Same model`,
    '✓ 示範AG AI · Antigravity · Model unknown Model unknown, counts as different',
    '✓ 小華 Person People always qualify',
  ])
    expect(english).toContain(line);
  expect(english.replace(/示範\w+|小華|劉昱志/g, ''), '沒有剩中文').not.toMatch(/[㐀-鿿]/);

  await openTeam();
  await expect(await expand(codex.participantId)).toContainText(
    new RegExp(`Tool · model: Codex · ${GPT}\\s*\\(reported at \\d+/\\d+ \\d+:\\d+ when reviewing\\)`),
  );
  await expect(await expand(ag.participantId)).toContainText(
    /Tool · model: Antigravity · Model unknown\s*This AI hasn't reported a model yet\. It will once its setup is updated\./,
  );
});
