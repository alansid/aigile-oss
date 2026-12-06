// 專案設定「連線與腳本」（舊 scripts/masked-url-ui-test.js 加上新增、開關、刪除）
import { expect } from '@playwright/test';
import { test } from './server';
import { ok, tokenLogin } from './settings-helpers';

// 只有 React 版有這些畫面；舊版沒有，跑下去會卡到逾時（CI 曾因此超過 40 分鐘）
test.skip(process.env.WEB !== 'react', '舊版沒有這個畫面');

const KEY = 'abcSECRETkey_0123456789';
const MASKED = 'discord.com/api/webhooks/1234…/••••';

test('masked-url-ui: 抽屜、遮罩網址、唯讀成員、四步新增、開關與刪除', async ({ page, server }) => {
  test.slow();
  const owner = await server.createAdmin();
  const member = (await server.post('/api/join', { name: '林小美', role: 'PG' })) as {
    token: string;
    participant: { participantId: string };
  };
  const pj = (await ok(server, owner, '/api/me')).projects[0] as string;
  const P = encodeURIComponent(pj);
  const EXT = `/api/projects/${P}/flow-ext`;
  await ok(server, owner, `/api/participants/${member.participant.participantId}/projects`, 'PUT', {
    projects: [pj],
  });
  await ok(server, owner, `${EXT}/connections`, 'POST', {
    name: '值班通知',
    url: `https://discord.com/api/webhooks/123456789012345678/${KEY}`,
    kind: 'notify',
  });
  const state = () => ok(server, owner, EXT);

  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await tokenLogin(page, server, owner, `/p/${P}/settings/automation`);
  await page.locator('[data-fa-conn]').click();
  await page.locator('[data-fa-dtab=set]').click();
  const drawer = page.locator('[data-fa-drawer]');
  await expect(drawer).toContainText(MASKED);
  await expect(drawer).toContainText('網址含金鑰，存了就不再顯示；留空沿用原本的，要換才貼新的。');
  await expect(page.locator('[data-fa-nowhen]')).toContainText('現在不會送');
  await expect(drawer).not.toContainText(KEY);

  await page.locator('[data-fa-edit="2"]').click();
  const url = page.locator('[data-fa-dlg] [data-ff=url]');
  await expect(url).toHaveValue('');
  expect(await url.getAttribute('placeholder')).toContain(MASKED);
  await expect(page.locator('[data-fa-dlg]')).toContainText('網址含金鑰，存了就不再顯示');
  await page.locator('[data-fa-dfoot] [data-close]').click();
  await expect(page.locator('[data-fa-dlg]')).toHaveCount(0);

  // 抽屜裡改「什麼時候送」：勾卡片建立
  await page.locator('[data-fa-edit="3"]').click();
  await page.locator('[data-fsubscription="card.created"]').check();
  await page.locator('[data-fa-go=save]').click();
  await expect(page.locator('[data-fa-dlg]')).toHaveCount(0);
  await expect.poll(async () => (await state()).connections[0].subscriptions).toEqual(['card.created']);
  expect((await state()).connections[0].urlHint).toBe(MASKED);
  await page.locator('[data-fa=close]').click();

  // 四步新增（全部自己設定）
  await page.locator('[data-fa=new]').click();
  await page.locator('[data-fa-template]').first().waitFor();
  await page.locator('[data-fa-dfoot] [data-close]').click();
  await page.locator('[data-fa=new]').click();
  await page.locator('[data-fa-template="slack"]').click();
  await page.locator('[data-fa-go=back]').click();
  await expect(page.locator('[data-fa-template="slack"]')).toBeVisible();
  await page.keyboard.press('Escape');

  // 清單開關與全部暫停
  const sw = page.locator('[data-fa-on]');
  await sw.click();
  await expect.poll(async () => (await state()).connections[0].enabled).toBe(false);
  await sw.click();
  await expect.poll(async () => (await state()).connections[0].enabled).toBe(true);
  // API 建的連線沒有打開總開關：清單上方顯示全部暫停中
  expect((await state()).on).toBe(false);
  await page.locator('[data-fa=resume]').click();
  await expect.poll(async () => (await state()).on).toBe(true);
  await page.locator('[data-fa=menu]').click();
  await page.getByRole('menuitem', { name: '全部暫停' }).click();
  await page.getByTestId('confirm-ok').click();
  await expect.poll(async () => (await state()).on).toBe(false);
  await page.locator('[data-fa=resume]').click();
  await expect.poll(async () => (await state()).on).toBe(true);

  // 等待秒數／自動暫停
  await page.locator('[data-fa-conn]').click();
  await page.locator('[data-fa-dtab=set]').click();
  await page.locator('[data-fa-policy="autoPause"]').click();
  await expect.poll(async () => (await state()).connections[0].autoPause).toBe(true);

  await page.locator('[data-fa-nowhen]').waitFor({ state: 'detached' });
  await page.locator('[data-fa=del]').click();
  await page.getByTestId('confirm-ok').click();
  await expect.poll(async () => (await state()).connections.length).toBe(0);

  // 沒有連線時四張起手卡；走完四步建一條
  await expect(page.locator('[data-fa-preset]')).toHaveCount(4);
  await page.locator('[data-fa-preset=custom]').click();
  await page.locator('[data-ff=url]').fill('https://example.com/hook');
  await page.locator('[data-fa-auth=bearer]').click();
  await page.locator('[data-ff=secret]').fill('key-123456');
  await page.locator('[data-fa-go=next]').click();
  await page.locator('[data-fsubscription="card.closed"]').check();
  await page.locator('[data-fa-go=next]').click();
  await page.locator('[data-ff=name]').fill('自動化');
  await page.locator('[data-fa-go=save]').click();
  await expect(page.locator('[data-fa-drawer]')).toContainText('自動化');
  const made = (await state()).connections[0];
  expect(made).toMatchObject({
    name: '自動化',
    host: 'example.com',
    subscriptions: ['card.closed'],
    auth: { type: 'bearer', hasSecret: true },
  });
  await page.locator('[data-fa=close]').click();

  // 從抽屜到流程設定的連結
  await ok(server, owner, `${EXT}/connections`, 'POST', {
    name: '沒勾事件',
    url: 'https://example.com/other',
    kind: 'notify',
  });
  await page.reload();
  await page.locator('[data-fa-conn]').filter({ hasText: '沒勾事件' }).click();
  await page.locator('[data-fa-dtab=set]').click();
  await page.locator('[data-fa-nowhen] a[data-settings-section=workflow]').click();
  await expect.poll(() => new URL(page.url()).pathname.endsWith('/settings/workflow')).toBe(true);

  // 一般成員：看得到名稱和狀態，看不到網址、金鑰，不能新增
  await tokenLogin(page, server, member.token, `/p/${P}/settings/automation`);
  await expect(page.locator('[data-fa-conn]').first()).toBeVisible();
  await expect(page.locator('[data-fa=new]')).toBeDisabled();
  await expect(page.locator('[data-fa-on]')).toHaveCount(0);
  await page.locator('[data-fa-conn]').first().click();
  await expect(page.locator('[data-fa-dtab=set]')).toHaveCount(0);
  await expect(page.locator('.fa')).not.toContainText('example.com');
  expect(errors).toEqual([]);
});
