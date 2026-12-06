// 訊息頁：兩版並排驗收找到的差異
import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { test } from './server';

const PROJECT = '預設專案';

test('停在最新一則、不存在的卡號不分組、載入中不能送、@ 選單寫專案、能復原刪掉的訊息', async ({
  page,
  server,
}) => {
  const s = await setup(server);
  const post = (token: string, text: string) =>
    call(server, token, '/api/messages', 'POST', { requestId: requestId(), project: PROJECT, text });
  const aiMessage = await post(s.ai, 'AI 說的話');
  for (let i = 0; i < 30; i++) await post(s.token, `第 ${i} 則`);
  await post(s.token, '[進度] 看一下 ZZZ-999 這個不存在的卡');
  await page.setViewportSize({ width: 1280, height: 720 });

  let release = () => {};
  const held = new Promise<void>(resolve => (release = resolve));
  await page.route(/\/api\/messages\?limit=100&span=12&min=30/, async route => {
    await held;
    await route.continue();
  });
  await openApp(page, server, '/p/main/messages');
  await expect(page.locator('#messages .skel-card').first()).toBeVisible();
  const input = page.locator('#input');
  await input.fill('還沒載好就送');
  await input.press('Enter');
  await expect(page.getByText('訊息還在載入，載好再送')).toBeVisible();
  await expect(input).toHaveValue('還沒載好就送');
  await input.fill('');
  release();

  await expect(page.locator('#messages')).toContainText('ZZZ-999');
  await expect(page.locator('#messages .cgrp')).toHaveCount(0);
  await expect(page.locator('#messages button', { hasText: 'ZZZ-999' })).toHaveCount(0);
  await expect(page.locator(`#msg-${aiMessage.messageId} .msg-role.ai`)).toHaveText('AI');
  await expect(page.locator('#ai-now .an-ai')).toContainText('程式助手');
  await expect(page.locator('#messages').getByText('ZZZ-999').last()).toBeInViewport();
  await expect(input).toBeInViewport();
  await expect(page.locator('#messages .win-divider')).toContainText('最近 12 小時');

  await input.click();
  await input.pressSequentially('@');
  await expect(page.locator('.at-list')).toContainText('所有人（預設專案）');
  await expect(page.locator('.at-list')).toContainText('通知預設專案的所有成員');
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
  const s = await setup(server);
  const ids: string[] = [];
  for (let i = 0; i < 130; i++) {
    const m = await call(server, s.token, '/api/messages', 'POST', {
      requestId: requestId(),
      project: PROJECT,
      text: `第 ${i} 則`,
    });
    ids.push(m.messageId);
  }
  await openApp(page, server, `/p/main/messages#msg-${ids[0]}`);
  await page.locator('#ctx-latest').click();
  await expect(page.locator(`#msg-${ids[129]}`)).toBeInViewport();
});
