// 原 scripts/skill-target-ui-test.js：「發給誰」三選一、角色含專案自訂角色、指定 AI、詳情裡改發給誰、我的 AI 看得到
import { expect } from '@playwright/test';
import { sql } from './board-helpers';
import { join, makeAi, openAiSkills, openLibrary, openUpload, publish, skillCard } from './skill-helpers';
import { test } from './server';
import { ok, tokenLogin } from './settings-helpers';

test('技能發給誰：三選一、改發給誰、我的 AI 看得到', async ({ page, server }) => {
  test.setTimeout(120_000);
  const boss = (await join(server, '林志明')).token;
  const custom = { duties: 'x', style: 'x', autonomy: 'x', mustConfirm: 'x', handoff: 'x' };
  sql(
    server,
    "INSERT INTO app_settings (key, value) VALUES ('roles:預設專案', ?)",
    JSON.stringify([{ key: 'NUT', role: '營養顧問', status: 'active', ...custom }]),
  );
  const pg = await makeAi(server, boss, '程式助手', 'PG');
  const sa = await makeAi(server, boss, '系統分析助手', 'SA');
  await makeAi(server, boss, '產品助手', 'PO');
  const skillId = await publish(server, boss, '預設專案', 'pg-only', { aiIds: [pg] });
  await tokenLogin(page, server, boss, '/my-ai');
  await expect(page.getByTestId('ai-new')).toBeVisible();
  const card = skillCard(page, 'pg-only');

  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 860 });
    await openLibrary(page, server);
    // 375 這輪前面 1280 已改成 PG、SA
    await expect(card).toContainText(width === 1280 ? '指定 1 隻 AI' : /PG.*SA/);

    await openUpload(page);
    const to = page.locator('.modal.sk-up .sk-to');
    const modes = to.locator('.sk-to-mode');
    await expect(modes).toHaveText(['所有 AI', '指定角色', '指定 AI']);
    await expect(modes.nth(0)).toHaveAttribute('aria-checked', 'true');
    await expect(modes.nth(1)).toHaveAttribute('aria-checked', 'false');
    await expect(modes.nth(2)).toHaveAttribute('aria-checked', 'false');
    await expect(to.locator('.sk-to-n')).toContainText('會裝到 3 隻 AI');
    // 指定角色：有 AI 在用的先列，其他收在「更多角色」；自訂角色在更多裡
    await to.locator('[data-sk-mode="roles"]').click();
    for (const key of ['PO', 'SA', 'PG']) await expect(to.locator(`[data-skrole="${key}"]`)).toBeVisible();
    await expect(to.locator('[data-skrole="UX"]')).toHaveCount(0);
    await expect(to.locator('.sk-to-n')).toContainText('先選角色');
    await to.locator('[data-sk-more]').click();
    await expect(to.locator('.sk-up-role', { hasText: '營養顧問' })).toBeVisible();
    await expect(to.locator('[data-skrole="UX"]')).toBeVisible();
    await to.locator('[data-skrole="SA"]').click();
    await expect(to.locator('.sk-to-n')).toContainText('會裝到 1 隻 AI');
    await expect(to.locator('[data-skrole="SA"]')).toBeFocused();
    // 指定 AI：沒選不能上架
    await to.locator('[data-sk-mode="ais"]').click();
    await expect(to.locator('.sk-to-n')).toContainText('先選 AI');
    await expect(page.locator('[data-sksend]')).toBeDisabled();
    expect((await to.locator('.sk-to-ai b').allTextContents()).sort()).toEqual(
      ['產品助手', '程式助手', '系統分析助手'].sort(),
    );
    await to.locator(`[data-sk-ai="${sa}"]`).click();
    await expect(to.locator('.sk-to-n')).toContainText('會裝到 1 隻 AI');
    const overflow = await page.locator('.modal.sk-up').evaluate(m => m.scrollWidth - m.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.locator('.modal.sk-up [data-skcancel]').click();
    await expect(page.locator('.modal.sk-up')).toHaveCount(0);

    if (width !== 1280) continue;
    // 詳情：看得到發給誰；改成指定角色 → 儲存，不用重傳
    await openLibrary(page, server);
    await card.click();
    const sec = page.locator('#sk-to-sec');
    await expect(sec).toContainText('指定 1 隻 AI：程式助手');
    await sec.locator('[data-skto]').click();
    await sec.locator('[data-sk-mode="roles"]').click();
    await expect(page.locator('[data-sktosave]')).toBeDisabled();
    await sec.locator('[data-skrole="PG"]').click();
    await sec.locator('[data-skrole="SA"]').click();
    await page.locator('[data-sktosave]').click();
    await expect(sec).toContainText('PG、SA');
    const now = await ok(server, boss, `/api/skills/${skillId}`);
    expect([now.version, now.roles.sort(), now.aiIds]).toEqual([1, ['PG', 'SA'], []]);
    await page.locator('.sk-drawer [data-skx]').click();
    await expect(page.locator('.sk-drawer')).toHaveCount(0);
  }

  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`${server.url}/my-ai`);
  const skills = await openAiSkills(page, pg);
  await expect(skills.locator('.sk-row')).toContainText('pg-only');
  await expect(skills.locator('.sk-row')).toContainText('發給 PG、SA');
});

test('技能庫保留登入碼，裝置登入回應未讀完時仍可開啟', async ({ page, server }) => {
  const { token } = await join(server, '林志明');
  await page.route(
    '**/api/auth/code',
    route => route.fulfill({ status: 200, contentType: 'application/json', body: '' }),
    { times: 1 },
  );
  await tokenLogin(page, server, token, '/my-ai');
  await expect(page.getByTestId('ai-new')).toBeVisible();
  await openLibrary(page, server);
});
