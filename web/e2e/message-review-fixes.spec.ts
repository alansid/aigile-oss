// 訊息頁：兩版並排驗收找到的差異
import { expect } from '@playwright/test';
import { call, openApp, requestId, setup, sql } from './board-helpers';
import { react, test } from './server';

const PROJECT = '預設專案';

test('停在最新一則、不存在的卡號不分組、載入中不能送、@ 選單寫專案、能復原刪掉的訊息', async ({
  page,
  server,
}) => {
  test.skip(process.env.WEB !== 'react', '舊版沒有這個畫面');
  const s = await setup(server);
  const post = (token: string, text: string) =>
    call(server, token, '/api/messages', 'POST', { requestId: requestId(), project: PROJECT, text });
  const aiMessage = await post(s.ai, 'AI 說的話');
  for (let i = 0; i < 30; i++) await post(s.token, `第 ${i} 則`);
  await post(s.token, '[進度] 看一下 ZZZ-999 這個不存在的卡');
  await page.setViewportSize({ width: 1280, height: 720 });

  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'zh'));
  await page.goto(server.url + '/login');
  await page.evaluate(token => localStorage.setItem('aigile-switch-token', token), s.token);
  let release = () => {};
  const held = new Promise<void>(resolve => (release = resolve));
  await page.route(/\/api\/messages\?limit=(?:100|300)&span=12&min=(?:20|30)/, async route => {
    await held;
    await route.continue();
  });
  await page.goto(server.url + '/p/main/messages');
  await expect(page.locator('#messages .skel-card').first()).toBeVisible();
  const input = page.locator('#input');
  await input.fill('還沒載好就送');
  await expect(page.locator('#send')).toBeDisabled();
  await input.press('Enter');
  await expect(page.getByText('訊息還在載入，載好再送')).toBeVisible();
  await expect(input).toHaveValue('還沒載好就送');
  await input.fill('');
  release();

  await expect(page.locator('#messages')).toContainText('ZZZ-999');
  await expect(page.locator('#messages .cgrp')).toHaveCount(0);
  await expect(page.locator('#messages button', { hasText: 'ZZZ-999' })).toHaveCount(0);
  await expect(page.locator(`#msg-${aiMessage.messageId} .msg-role.ai`)).toHaveText('AI');
  if (react) {
    await expect(page.locator('#tb-page .msg-q')).toHaveCount(1);
    await expect(page.locator('#ai-now [data-ainow-more]')).toContainText('＋1');
    await page.locator('#ai-now [data-ainow-more]').click();
    await expect(page.locator('.modal .an-sheet .an-ai')).toContainText('程式助手');
    await page.locator('.modal .modal-x, .modal [data-close]').first().click();
  } else {
    await expect(page.locator('#ai-now .an-ai')).toContainText('程式助手');
  }
  await expect(page.locator('#messages').getByText('ZZZ-999').last()).toBeInViewport();
  await expect(input).toBeInViewport();
  await expect(page.locator('#messages .win-divider')).toContainText('最近 12 小時');

  await input.click();
  await input.pressSequentially('@');
  await expect(page.locator(react ? '.at-list' : '#mention-list')).toContainText('所有人（預設專案）');
  await expect(page.locator(react ? '.at-list' : '#mention-list')).toContainText('通知預設專案的所有成員');
  await page.keyboard.press('Escape');
  await input.fill('');

  const theirs = page.locator(`#msg-${aiMessage.messageId}`);
  await theirs.hover();
  await theirs.locator('[data-message-permission]').click();
  await theirs.locator(`[data-message-recovery="${aiMessage.messageId}"]`).click();
  await page.getByRole('dialog').getByRole('button', { name: '刪除' }).click();
  await expect(theirs).toContainText('已刪除');
  await page.reload();
  const removed = page.locator(`#msg-${aiMessage.messageId}`);
  await removed.hover();
  await removed.locator('[data-message-permission]').click();
  const restore = removed.getByRole('button', { name: '復原訊息' });
  await restore.click();
  await expect(removed).toContainText('AI 說的話');
});

test('跳到舊訊息再按回到最新：停在最新一則', async ({ page, server }) => {
  test.skip(process.env.WEB !== 'react', '舊版沒有這個畫面');
  const s = await setup(server);
  test.setTimeout(120_000);
  if (!react) await page.setViewportSize({ width: 600, height: 800 });
  const ids: string[] = [];
  for (let i = 0; i < 130; i++) {
    const m = await call(server, i === 0 && !react ? s.ai : s.token, '/api/messages', 'POST', {
      requestId: requestId(),
      project: PROJECT,
      ...(i === 0 && !react ? { recipientIds: [s.meId], replyFrom: [s.meId] } : {}),
      text: `第 ${i} 則`,
    });
    ids.push(m.messageId);
  }
  if (react) {
    await openApp(page, server, `/p/main/messages#msg-${ids[0]}`);
  } else {
    await openApp(page, server, '/p/main/inbox');
    await page.locator(`[data-note-goto="${ids[0]}"]`).click();
  }
  await page.locator('#ctx-latest').click();
  await expect(page.locator(`#msg-${ids[129]}`)).toBeInViewport();
});

test('單排精簡 AI 狀態列與單一訊息搜尋框（只測 React 版）', async ({ page, server }) => {
  test.skip(!react, 'PLAT-692 只改 React 版');
  const s = await setup(server);
  const now = Date.now();
  const mkAi = async (name: string) =>
    call(server, s.token, '/api/my-ais', 'POST', {
      projects: [PROJECT],
      roleKey: 'PG',
      role: 'PG',
      name,
      duties: 'x',
      style: 'x',
      autonomy: 'x',
      mustConfirm: 'x',
      handoff: 'x',
    });

  // 7 隻在線工作中 + 1 隻在線待命 + 2 隻 Token 已過期
  sql(server, 'UPDATE participants SET last_seen_at = ?, standby_at = ? WHERE id = ?', now, now, s.aiId);
  await call(server, s.ai, '/api/cards', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    title: '進行中卡0',
    ownerId: s.aiId,
    status: '進行中',
  });
  for (let i = 1; i <= 6; i++) {
    const ai = await mkAi(`開發助手${i}`);
    sql(
      server,
      'UPDATE participants SET last_seen_at = ?, standby_at = ? WHERE id = ?',
      now,
      now,
      ai.participantId,
    );
    await call(server, s.token, '/api/cards', 'POST', {
      requestId: requestId(),
      project: PROJECT,
      title: `進行中卡${i}`,
      ownerId: ai.participantId,
      status: '進行中',
    });
  }
  const idle = await mkAi('待命助手');
  sql(
    server,
    'UPDATE participants SET last_seen_at = ?, standby_at = ? WHERE id = ?',
    now,
    now,
    idle.participantId,
  );
  for (const name of ['過期助手甲', '過期助手乙']) {
    const exp = await mkAi(name);
    sql(
      server,
      'UPDATE participants SET last_seen_at = ?, token_expires_at = 1 WHERE id = ?',
      now - 10_000,
      exp.participantId,
    );
  }

  await page.setViewportSize({ width: 1280, height: 720 });
  await openApp(page, server, '/p/main/messages');
  await expect(page.locator('#tb-page .msg-q')).toHaveCount(1);

  const strip = page.locator('#ai-now .an-strip');
  await expect(strip.locator('.an-ai')).toHaveCount(5);
  await expect(strip).not.toContainText('過期助手');
  await expect(strip).not.toContainText('待命助手');
  await expect(strip).not.toContainText('在做');
  await expect(strip.locator('[data-ainow-more]')).toHaveText('＋5');

  const box = await strip.boundingBox();
  expect(box?.height ?? 999).toBeLessThanOrEqual(38);

  const shots = process.env.PLAT692_SHOTS;
  if (shots) {
    await page.screenshot({ path: `${shots}/after-1280-light-zh.png` });
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dark';
    });
    await page.screenshot({ path: `${shots}/after-1280-dark-zh.png` });
  }

  await strip.locator('[data-ainow-more]').click();
  await expect(page.locator('.modal .an-sheet .an-ai')).toHaveCount(10);
  await expect(page.locator('.modal .an-sheet')).toContainText('過期助手甲');
  await page.locator('.modal .modal-x, .modal [data-close]').first().click();

  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'en'));
  await page.evaluate(() => {
    delete document.documentElement.dataset.theme;
  });
  await page.reload();
  await expect(page.locator('#ai-now .an-strip .an-team')).toContainText('Team status');
  await expect(page.locator('#ai-now [data-ainow-more]')).toHaveText('+5');
  if (shots) await page.screenshot({ path: `${shots}/after-1280-en.png` });
});
