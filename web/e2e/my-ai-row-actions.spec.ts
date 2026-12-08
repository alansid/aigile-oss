// 我的 AI 列尾統一兩顆按鈕（自動啟動／手動接上）、離線禁用、強制停止仍心跳警告、過期維持重發 Token 與深淺／窄版
import path from 'node:path';
import { expect } from '@playwright/test';
import { noHScroll, ok, tokenLogin } from './settings-helpers';
import { react, test } from './server';

test('my-ai row actions: auto start and connect manually buttons, offline, ignored force-stop, expired token', async ({
  page,
  server,
}) => {
  test.skip(!react, 'React only');

  const owner = (await ok(server, null, '/api/join', 'POST', { name: '劉昱志', role: 'PO' })) as {
    token: string;
  };
  await ok(server, owner.token, '/api/my-ais', 'POST', {
    name: '未接小美',
    roleKey: 'PG',
    role: '程式開發',
    projects: ['預設專案'],
    duties: '開發',
    style: '簡潔',
    autonomy: '依規則',
    mustConfirm: '無',
    handoff: '交給下一個',
  });
  await ok(server, owner.token, '/api/my-ais', 'POST', {
    name: '離線阿廷',
    roleKey: 'QA',
    role: '品質驗收',
    projects: ['預設專案'],
    duties: '驗收',
    style: '簡潔',
    autonomy: '依規則',
    mustConfirm: '無',
    handoff: '交給下一個',
  });
  await ok(server, owner.token, '/api/my-ais', 'POST', {
    name: '心跳小豪',
    roleKey: 'UX',
    role: '使用體驗',
    projects: ['預設專案'],
    duties: '設計',
    style: '簡潔',
    autonomy: '依規則',
    mustConfirm: '無',
    handoff: '交給下一個',
  });
  await ok(server, owner.token, '/api/my-ais', 'POST', {
    name: '過期阿明',
    roleKey: 'PG',
    role: '程式開發',
    projects: ['預設專案'],
    duties: '開發',
    style: '簡潔',
    autonomy: '依規則',
    mustConfirm: '無',
    handoff: '交給下一個',
  });

  await page.route('**/api/my-ais', async route => {
    if (route.request().method() !== 'GET') return route.continue();
    const data = await (await route.fetch()).json();
    data.items = data.items.map((a: { name: string }) => {
      if (a.name === '心跳小豪') {
        return {
          ...a,
          forceStop: { state: 'ignored', beats: 3, at: new Date().toISOString(), byName: '劉昱志' },
        };
      }
      if (a.name === '過期阿明') {
        return { ...a, expiresAt: '2020-01-01T00:00:00.000Z' };
      }
      return a;
    });
    return route.fulfill({ json: data });
  });

  await page.route('**/api/launcher', async route => {
    const data = await (await route.fetch()).json();
    const listRes = await fetch(server.url + '/api/my-ais', {
      headers: { Authorization: 'Bearer ' + owner.token },
    });
    const aisJson = (await listRes.json()) as { items: Array<{ participantId: string; name: string }> };
    const offAi = aisJson.items.find(x => x.name === '離線阿廷');
    const beatAi = aisJson.items.find(x => x.name === '心跳小豪');
    if (offAi) {
      data.ais[offAi.participantId] = {
        registered: true,
        launcherId: 'pc_off',
        launcherName: 'Studio-PC',
        launcherOnline: false,
      };
    }
    if (beatAi) {
      data.ais[beatAi.participantId] = {
        registered: true,
        launcherId: 'pc_on',
        launcherName: 'Work-PC',
        launcherOnline: true,
      };
    }
    return route.fulfill({ json: data });
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'zh'));
  await tokenLogin(page, server, owner.token, '/my-ai');

  // 1) 沒登記啟動器的 AI：顯示「自動啟動」＋「手動接上」
  const meiRow = page.getByTestId('ai-row').filter({ hasText: '未接小美' });
  await expect(meiRow.getByRole('button', { name: '自動啟動', exact: true })).toBeVisible();
  await expect(meiRow.getByRole('button', { name: '手動接上', exact: true })).toBeVisible();

  // 2) 離線啟動器：「自動啟動」反灰禁用，「手動接上」可用
  const tingRow = page.getByTestId('ai-row').filter({ hasText: '離線阿廷' });
  await expect(tingRow.getByRole('button', { name: '自動啟動', exact: true })).toBeDisabled();
  await expect(tingRow.getByRole('button', { name: '手動接上', exact: true })).toBeEnabled();

  // 3) 強制停止仍送心跳：「怎麼停？」＋「自動啟動」＋「手動接上」
  const haoRow = page.getByTestId('ai-row').filter({ hasText: '心跳小豪' });
  await expect(haoRow.getByRole('button', { name: '怎麼停？', exact: true })).toBeVisible();
  await expect(haoRow.getByRole('button', { name: '自動啟動', exact: true })).toBeVisible();
  await expect(haoRow.getByRole('button', { name: '手動接上', exact: true })).toBeVisible();

  // 4) 過期 AI：維持單顆「重發 Token」
  const mingRow = page.getByTestId('ai-row').filter({ hasText: '過期阿明' });
  await expect(mingRow.getByRole('button', { name: '重發 Token', exact: true })).toBeVisible();
  await expect(mingRow.getByRole('button', { name: '自動啟動', exact: true })).toHaveCount(0);

  if (process.env.SHOT_DIR) {
    await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'plat777-zh-light.png') });
  }

  // 按「手動接上」直開「貼進 AI 對話」接法，不會開「在電腦上跑」
  await meiRow.getByRole('button', { name: '手動接上', exact: true }).click();
  await meiRow.getByTestId('ai-tool-claude').click();
  await expect(meiRow.locator('.ma-way[data-way="line"]')).toBeVisible();

  // 心跳小豪按「自動啟動」直接送出啟動，不跳確認框
  const launched = page.waitForRequest(r => r.method() === 'POST' && /\/launch$/.test(r.url()));
  await haoRow.getByRole('button', { name: '自動啟動', exact: true }).click();
  await launched;
  await expect(page.locator('.confirm-root')).toHaveCount(0);

  // 英文深色 1280px 驗證
  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'en'));
  await page.reload();
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await expect(meiRow.getByRole('button', { name: 'Auto start', exact: true })).toBeVisible();
  await expect(meiRow.getByRole('button', { name: 'Connect manually', exact: true })).toBeVisible();
  expect(await noHScroll(page)).toBe(true);
  if (process.env.SHOT_DIR) {
    await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'plat777-en-dark.png') });
  }

  // 窄版 375px 無水平捲軸
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await noHScroll(page)).toBe(true);
});
