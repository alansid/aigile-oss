import { expect, type Page } from '@playwright/test';
import { openDb, test, type Server } from './server';

async function tokenLogin(page: Page, server: Server, token: string, pathUrl = '/') {
  await page.goto(`${server.url}/login`);
  await page.evaluate(t => localStorage.setItem('aigile-switch-token', t), token);
  await page.goto(`${server.url}${pathUrl}`);
  await expect(page.locator('#app')).toBeVisible({ timeout: 15000 });
}

async function apiJson(server: Server, token: string, apiPath: string, method = 'GET', body?: unknown) {
  const res = await fetch(`${server.url}${apiPath}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, body: json as Record<string, unknown> };
}

async function joinMember(server: Server, name: string, role: string) {
  const res = await apiJson(server, '', '/api/join', 'POST', { name, role });
  expect(res.status).toBe(201);
  return res.body as {
    token: string;
    participant: { participantId: string; name: string };
  };
}

async function openCard(page: Page, server: Server, cardId: string) {
  await expect(page.locator('#app')).toBeVisible({ timeout: 15000 });
  const card = page.locator(`[data-card="${cardId}"]`).first();
  if ((await card.count()) > 0) {
    await expect(card).toBeVisible({ timeout: 15000 });
    await card.click();
  } else {
    await page.goto(`${server.url}/p/main/work#card/${encodeURIComponent(cardId)}`);
  }
  await expect(page.locator('#card-drawer .drawer-body')).toBeVisible({
    timeout: 8000,
  });
}

test('review-ui: 審查設定、送審視窗、要改與已審查、請你審查與同意 commit 審查欄、看 diff 與英文介面', async ({
  page,
  server,
}) => {
  test.slow();
  const SHA1 = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
  const SHA2 = '9f8e7d6c5b4a39281706f5e4d3c2b1a098765432';
  const SHA3 = '4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f';
  const PJ = encodeURIComponent('預設專案');
  const SET = `/api/projects/${PJ}/review-settings`;
  const sqlRun = (sqlText: string, ...params: (string | number | null)[]) => {
    const db = openDb(server);
    try {
      db.prepare(sqlText).run(...params);
    } finally {
      db.close();
    }
  };

  const liu = await joinMember(server, '林志明', 'PO');
  const hua = await joinMember(server, '小華', 'PG');
  await apiJson(server, liu.token, `/api/participants/${hua.participant.participantId}/projects`, 'PUT', {
    projects: ['預設專案'],
  });
  const mkAi = async (ownerToken: string, name: string, tl: string | null) => {
    const a = (
      await apiJson(server, ownerToken, '/api/my-ais', 'POST', {
        projects: ['預設專案'],
        roleKey: 'PG',
        role: '程式開發',
        name,
        duties: 'x',
        style: 'x',
        autonomy: 'x',
        mustConfirm: 'x',
        handoff: 'x',
      })
    ).body as { participantId: string; token: string };
    if (tl) sqlRun('INSERT INTO skill_syncs (ai_id, tool) VALUES (?, ?)', a.participantId, tl);
    return a;
  };
  const pg = await mkAi(liu.token, '示範PG', 'claude');
  const cx = await mkAi(hua.token, '示範Codex', 'codex');
  await mkAi(hua.token, '示範AG', null);

  let rq = 0;
  const mkCard = async (title: string) =>
    String(
      (
        await apiJson(server, pg.token, '/api/cards', 'POST', {
          project: '預設專案',
          title,
          ownerId: pg.participantId,
          requestId: `rv-${++rq}`,
        })
      ).body.cardId,
    );
  const K = await mkCard('報價單匯出加上幣別欄');
  const requestRv = (tok: string, key: string, body: Record<string, unknown>) =>
    apiJson(server, tok, `/api/cards/${key}/review-request`, 'POST', {
      note: '報價單匯出多一欄幣別；跑了 export-test，全過。',
      ...body,
    });
  const reviewRv = (tok: string, key: string, body: Record<string, unknown>) =>
    apiJson(server, tok, `/api/cards/${key}/review`, 'POST', body);
  const askCommit = (key: string, sha: string) =>
    apiJson(server, pg.token, '/api/messages', 'POST', {
      project: '預設專案',
      text: `[需確認] ${key} 請同意 commit：報價單匯出加上幣別欄（版本 ${sha.slice(0, 7)}，完整 40 碼 SHA 等 commit 後附上）`,
      requestId: `ask-${++rq}`,
    });

  const normText = async (sel: string) => {
    const loc = page.locator(sel).first();
    await expect(loc).toBeVisible({ timeout: 5000 });
    return (await loc.innerText()).replace(/\s+/g, ' ').trim();
  };
  const noHScroll = async () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  const sizes = [
    [1280, 900, '1280'],
    [375, 812, '375'],
  ] as const;

  const putRes = await apiJson(server, liu.token, SET, 'PUT', { cards: 'code' });
  expect(putRes.status).toBe(200);
  expect(((await apiJson(server, liu.token, SET)).body.settings as { cards: string }).cards).toBe('code');

  const openDrawer = async (key: string) => {
    await tokenLogin(page, server, liu.token, '/p/main/work');
    await openCard(page, server, key);
    await expect(page.locator('#card-drawer .rv-box')).toBeVisible({ timeout: 8000 });
  };
  for (const [w, h, tag] of sizes) {
    await page.setViewportSize({ width: w, height: h });
    await openDrawer(K);
    expect(await normText('#card-drawer .rv-box')).toBe(
      '審查 還沒送審 這個專案的程式卡要 1 位審查通過，才能整合上線。 送審',
    );
    await page.locator('#card-drawer [data-act="rv-request"]').click();
    const rvForm = page.locator('#rv-form, #rv-req-form').first();
    await expect(rvForm).toBeVisible({ timeout: 8000 });
    expect(await noHScroll(), `G ${tag} 送審視窗不橫向捲動`).toBe(true);
    await rvForm.locator('[name="branch"]').fill('feat/x');
    await expect(rvForm.locator('[data-rv-auto]')).toHaveText('（自動判斷：有附分支）');
    if (tag === '375') break;
    await page
      .locator(
        '#modal-root [data-close]:visible, [role="dialog"] [data-close]:visible, [role="dialog"] .modal-x:not([data-close-drawer]):visible',
      )
      .first()
      .click();
  }
  const rvForm = page.locator('#rv-form, #rv-req-form').first();
  await rvForm.locator('[name="version"]').fill(SHA1);
  await rvForm.locator('[name="branch"]').fill('feat/currency');
  await rvForm.locator('[name="note"]').fill('報價單匯出多一欄幣別；跑了 export-test，全過。');
  const nativeSel = rvForm.locator('select[name="reviewerId"]');
  if ((await nativeSel.count()) > 0) {
    await nativeSel.selectOption(cx.participantId);
    await rvForm.evaluate(f => (f as HTMLFormElement).requestSubmit());
  } else {
    await rvForm.getByRole('button', { name: /審查者/ }).click();
    await page
      .locator('[role="option"], [role="listbox"] button, .select-pop button', { hasText: /示範Codex/ })
      .first()
      .click();
    await page.getByRole('dialog', { name: '送審' }).getByRole('button', { name: '送審' }).click();
  }
  await expect(page.locator('#card-drawer .rv-box')).toContainText('示範Codex', { timeout: 8000 });
  await expect(page.locator('#card-drawer .rv-box')).toContainText(/等審查|等 示範Codex 審查/);

  await reviewRv(cx.token, K, {
    version: SHA1,
    result: 'changes',
    comment: '拿掉了「不會連正式庫」的檢查，請加回來；幣別欄沒有測空值。',
  });
  for (const [w, h, tag] of sizes) {
    await page.setViewportSize({ width: w, height: h });
    await openDrawer(K);
    const t = await normText('#card-drawer .rv-box');
    expect(t, `C ${tag} 要改`).toMatch(/審查與程式變更 要改.*示範Codex/);
    expect(t, `C ${tag} 要改意見`).toContain('拿掉了「不會連正式庫」的檢查');
    expect(await noHScroll(), `G ${tag} 卡片不橫向捲動`).toBe(true);
  }
  await requestRv(liu.token, K, { version: SHA2, note: '檢查加回來了，空值有測。' });
  await reviewRv(cx.token, K, { version: SHA2, result: 'pass', comment: '檢查加回來了，空值有測。可以。' });
  for (const [w, h, tag] of sizes) {
    await page.setViewportSize({ width: w, height: h });
    await openDrawer(K);
    const t = await normText('#card-drawer .rv-box');
    expect(t, `C ${tag} 已審查`).toMatch(/審查與程式變更 (?:✅ )?已審查.*示範Codex.*通過 9f8e7d6/);
  }

  const goodAsk = await askCommit(K, SHA2);
  const badAsk = await askCommit(K, SHA3);
  expect(goodAsk.status).toBe(201);
  expect(badAsk.status).toBe(201);
  for (const [w, h, tag] of sizes) {
    await page.setViewportSize({ width: w, height: h });
    await tokenLogin(page, server, liu.token, '/p/main/inbox');
    for (const messageId of [goodAsk.body.messageId, badAsk.body.messageId]) {
      await page.locator(`[data-response-item="message:${messageId}"] .attention-question`).click();
    }
    const confRow = page.locator('.conf-row', { hasText: `版本 ${SHA2.slice(0, 7)}，` });
    await expect(confRow.locator('.rv-box')).toBeVisible({ timeout: 15000 });
    await expect(confRow.locator('.rv-box')).toContainText('✅ 已審查');
    await expect(confRow.locator('[data-auth="commit"]')).toBeVisible();
    const badRow = page.locator('.conf-row', { hasText: `版本 ${SHA3.slice(0, 7)}，` });
    await expect(badRow.locator('.rv-box')).toContainText('⚠ 版本對不上', { timeout: 15000 });
    expect(await noHScroll(), `G ${tag} 要你處理不橫向捲動`).toBe(true);
  }
  const badRow = page.locator('.conf-row', { hasText: `版本 ${SHA3.slice(0, 7)}，` });
  await badRow.locator('[data-rv-back]').click();
  await expect(page.locator('#toast, .toast').first()).toContainText('已退回，請它重新送審', {
    timeout: 8000,
  });

  const K2 = await mkCard('報價單加上匯率換算');
  await requestRv(pg.token, K2, {
    version: SHA1,
    reviewerId: liu.participant.participantId,
    note: '加匯率換算；跑了 rate-test，全過。',
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await tokenLogin(page, server, liu.token, '/p/main/inbox');
  await page.locator(`[data-attention-focus="r:${K2}"] .attention-question`).click();
  const rvRow = page.locator(`[data-rv-row="${K2}"]`);
  await expect(rvRow).toBeVisible({ timeout: 15000 });
  await rvRow.locator('[data-rv-changes]').click();
  await expect(page.locator('#rv-cmt')).toBeVisible({ timeout: 5000 });
  await page.locator('#rv-cmt').evaluate(f => (f as HTMLFormElement).requestSubmit());
  await expect(page.locator('#rv-cmt')).toBeVisible();
  await page
    .locator(
      '#modal-root [data-close]:visible, [role="dialog"] [data-close]:visible, [role="dialog"] .modal-x:not([data-close-drawer]):visible',
    )
    .first()
    .click();
  await rvRow.locator('[data-rv-pass]').click();
  await expect(page.locator(`[data-rv-done="${K2}"] [data-rv-commit]`)).toBeVisible({ timeout: 8000 });
  await page.locator(`[data-rv-done="${K2}"] [data-rv-commit]`).click();
  await expect(page.locator('#toast, .toast').first()).toContainText('已同意 commit', { timeout: 8000 });

  const K3 = await mkCard('匯出報表補 diff 檢視');
  await apiJson(server, liu.token, SET, 'PUT', { cards: 'code', diffUpload: true });
  const upDiff = await fetch(
    `${server.url}/api/cards/${encodeURIComponent(K3)}/review-diff?declared=review-diff&version=${SHA1}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${pg.token}`, 'Content-Type': 'text/plain' },
      body: 'diff --git a/src/export.js b/src/export.js\n+export const ok = true;\n',
    },
  );
  expect(upDiff.status).toBe(201);
  const { docId: diffId } = (await upDiff.json()) as { docId: string };
  await requestRv(pg.token, K3, {
    version: SHA1,
    diffDocId: diffId,
    reviewerId: liu.participant.participantId,
    note: '附 diff 檢視',
  });
  await tokenLogin(page, server, liu.token, '/p/main/inbox');
  await page.locator(`[data-attention-focus="r:${K3}"] .attention-question`).click();
  const diffBtn = page.locator(`[data-rv-row="${K3}"] [data-rv-diff="${diffId}"]`);
  await expect(diffBtn).toBeVisible({ timeout: 15000 });
  await diffBtn.click();
  await expect(page.locator('.rv-diff-pre')).toContainText('+export const ok = true;', { timeout: 8000 });
});

test('review-model-ui: 卡片審查欄顯示審查者工具與模型、規則說明、模型不明與歷次紀錄（含英文）', async ({
  page,
  server,
}) => {
  test.slow();
  const SHA1 = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
  const OPUS = 'claude-opus-5-5';
  const SONNET = 'claude-sonnet-5-5';
  const GPT = 'gpt-5.1-codex';
  const PJ = encodeURIComponent('預設專案');
  const SET = `/api/projects/${PJ}/review-settings`;
  const sqlRun = (sqlText: string, ...params: (string | number | null)[]) => {
    const db = openDb(server);
    try {
      db.prepare(sqlText).run(...params);
    } finally {
      db.close();
    }
  };

  const liu = await joinMember(server, '劉昱志', 'PO');
  const hua = await joinMember(server, '小華', 'PG');
  await apiJson(server, liu.token, `/api/participants/${hua.participant.participantId}/projects`, 'PUT', {
    projects: ['預設專案'],
  });
  const mkAi = async (ownerToken: string, name: string, tl: string | null, model: string | null) => {
    const a = (
      await apiJson(server, ownerToken, '/api/my-ais', 'POST', {
        projects: ['預設專案'],
        roleKey: 'PG',
        role: '程式開發',
        name,
        duties: 'x',
        style: 'x',
        autonomy: 'x',
        mustConfirm: 'x',
        handoff: 'x',
      })
    ).body as { participantId: string; token: string };
    if (tl) sqlRun('INSERT INTO skill_syncs (ai_id, tool) VALUES (?, ?)', a.participantId, tl);
    if (model) {
      const mr = await apiJson(server, a.token, '/api/me/model', 'PUT', { model });
      expect(mr.status).toBe(200);
    }
    return a;
  };
  const pg = await mkAi(liu.token, '示範PG', 'claude', OPUS);
  const pg2 = await mkAi(liu.token, '示範PG2', 'claude', OPUS);
  const po = await mkAi(liu.token, '示範PO', 'claude', SONNET);
  const cx = await mkAi(hua.token, '示範Codex', 'codex', GPT);
  const ag = await mkAi(hua.token, '示範AG', 'antigravity', null);
  await apiJson(server, liu.token, SET, 'PUT', { cards: 'code' });

  let rq = 0;
  const mkCard = async (title: string) =>
    String(
      (
        await apiJson(server, pg.token, '/api/cards', 'POST', {
          project: '預設專案',
          title,
          ownerId: pg.participantId,
          requestId: `rvm-${++rq}`,
        })
      ).body.cardId,
    );
  const reqRv = (key: string, body: Record<string, unknown>) =>
    apiJson(server, pg.token, `/api/cards/${key}/review-request`, 'POST', {
      version: SHA1,
      note: '報價單匯出多一欄幣別；跑了 export-test，全過。',
      model: OPUS,
      ...body,
    });
  const revRv = (tok: string, key: string, body: Record<string, unknown>) =>
    apiJson(server, tok, `/api/cards/${key}/review`, 'POST', { version: SHA1, result: 'pass', ...body });

  const Kv = await mkCard('報價單匯出加上幣別欄');
  expect((await reqRv(Kv, { reviewerId: cx.participantId })).status).toBe(200);
  expect((await revRv(cx.token, Kv, { model: GPT, comment: '可以。' })).status).toBe(200);

  await apiJson(server, liu.token, SET, 'PUT', { differ: 'model' });
  const Km = await mkCard('報價單加上匯率換算');
  expect((await reqRv(Km, { reviewerId: po.participantId })).status).toBe(200);
  await apiJson(server, pg.token, '/api/me/model', 'PUT', { model: 'claude-fable-5-2' });
  expect((await revRv(po.token, Km, { model: SONNET })).status).toBe(200);

  const Ku = await mkCard('匯出檔名加日期');
  await apiJson(server, pg.token, '/api/me/model', 'PUT', { model: OPUS });
  expect((await reqRv(Ku, { reviewerId: ag.participantId })).status).toBe(200);
  expect((await revRv(ag.token, Ku, {})).status).toBe(200);

  await apiJson(server, liu.token, SET, 'PUT', { differ: 'any' });
  const Ka = await mkCard('匯出加總列');
  await reqRv(Ka, { reviewerId: pg2.participantId });
  await revRv(pg2.token, Ka, { model: OPUS });

  const openDrawer = async (key: string) => {
    await tokenLogin(page, server, liu.token, '/p/main/work');
    await openCard(page, server, key);
    await expect(page.locator('#card-drawer .rv-box')).toBeVisible({ timeout: 8000 });
  };
  const rvText = async () =>
    (await page.locator('#card-drawer .rv-box').innerText()).replace(/\s+/g, ' ').trim();
  const noHScroll = async () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);

  for (const [w, h, tag] of [
    [1280, 900, '1280'],
    [375, 812, '375'],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    await apiJson(server, liu.token, SET, 'PUT', { differ: 'model' });
    await openDrawer(Km);
    const box = await rvText();
    expect(box, `B ${tag} 不同模型`).toContain(`示範PO AI · Claude · ${SONNET}`);
    expect(box, `B ${tag} 不同模型規則`).toContain(
      `專案規則：不同模型。寫的是 ${OPUS}、審的是 ${SONNET}，符合。`,
    );
    expect(await noHScroll(), `C ${tag} 卡片不橫向捲動`).toBe(true);

    await openDrawer(Ku);
    const unk = await rvText();
    expect(unk, `B ${tag} 模型不明`).toContain('示範AG AI · Antigravity · 模型不明');
    expect(unk, `B ${tag} 模型不明提示`).toContain('這隻 AI 沒回報模型，當作跟作者不一樣。');
    await expect(page.locator('#card-drawer .rv-box .rv-tag')).toHaveClass(/unk/);

    await apiJson(server, liu.token, SET, 'PUT', { differ: 'vendor' });
    await openDrawer(Kv);
    expect(await rvText(), `B ${tag} 不同家`).toContain(`示範Codex AI · Codex · ${GPT}`);

    await apiJson(server, liu.token, SET, 'PUT', { differ: 'any' });
    await openDrawer(Ka);
    await expect(page.locator('#card-drawer .rv-rule')).toHaveCount(0);
    expect(await rvText(), `B ${tag} 不限`).toContain(`示範PG2 AI · Claude · ${OPUS}`);
  }

  await page.setViewportSize({ width: 1280, height: 900 });
  await apiJson(server, liu.token, SET, 'PUT', { differ: 'model' });
  await page.goto(`${server.url}/login`);
  await page.evaluate(t => {
    localStorage.setItem('aigile-switch-token', t);
    localStorage.setItem('aigile-lang', 'en');
  }, liu.token);
  await page.goto(`${server.url}/p/main/work`);
  await page.waitForFunction(() => document.documentElement.lang === 'en', undefined, { timeout: 15000 });
  await openCard(page, server, Km);
  await expect(page.locator('#card-drawer .rv-box')).toContainText(
    `Project rule: different model. Written with ${OPUS}, reviewed with ${SONNET}: OK.`,
    { timeout: 8000 },
  );
  await page.goto(`${server.url}/p/main/work`);
  await openCard(page, server, Ku);
  await expect(page.locator('#card-drawer .rv-box')).toContainText(
    "This AI didn't report its model, so it counts as different from the author.",
    { timeout: 8000 },
  );
});
