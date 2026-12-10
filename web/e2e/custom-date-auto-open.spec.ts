// 時間選「自訂日期」面板直接打開；沒選就關掉，回到原本的時間條件
import { expect } from '@playwright/test';
import { react, test } from './server';
import { ok, tokenLogin } from './settings-helpers';

test.skip(!react, '只在 React 畫面');

test('訊息篩選與看板篩選：選自訂日期自動打開，關掉不選維持原條件', async ({ page, server }) => {
  const boss = await ok(server, null, '/api/join', 'POST', { name: '劉昱志', role: 'PO' });
  const project = (await ok(server, boss.token, '/api/projects')).items[0];
  const slug = encodeURIComponent(project.slug || project.id);
  await ok(server, boss.token, '/api/cards', 'POST', {
    project: project.id,
    title: '一張卡',
    requestId: 'req-auto-open',
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  const pop = page.getByTestId('date-picker-popover');

  await tokenLogin(page, server, boss.token, `/p/${slug}/messages`);
  await page.locator('.tb-filter-btn:visible').first().click();
  const drawer = page.locator('#msg-flt-drawer');
  const time = drawer.getByRole('button', { name: '時間' });
  const pick = async (name: string) => {
    await time.click();
    await page.locator('.ui-sel-opt', { hasText: name }).click();
  };
  await pick('今天');
  await pick('自訂日期');
  await expect(pop).toBeVisible();
  // 開著沒有被剛關掉的下拉搶走
  await page.waitForTimeout(300);
  await expect(pop).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(pop).toBeHidden();
  await expect(time).toContainText('今天');

  // 有選完成：停在自訂日期
  await pick('自訂日期');
  await pop.getByRole('button', { name: '上個月' }).click();
  const day = pop.locator('button[data-ymd]:not(:disabled)').nth(10);
  await day.click();
  await day.click();
  await pop.locator('[data-dp-done]').click();
  await expect(pop).toBeHidden();
  await expect(time).toContainText('自訂日期');
  // 之後自己點開再關掉，不會被還原
  await drawer.locator('[data-flt-m-from]').click();
  await expect(pop).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(time).toContainText('自訂日期');

  await page.goto(`${server.url}/p/${slug}/work`);
  await page.locator('[data-tb-filter]:visible, [data-flt-toggle]:visible').first().click();
  await page.locator('[data-wf-open="time"]').click();
  const filter = page.locator('[data-wf-pop="time"]');
  await filter.locator('input[value="today"]').check();
  await page.locator('[data-wf-open="time"]').click();
  await filter.locator('input[value="custom"]').check();
  await expect(pop).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(pop).toBeHidden();
  await expect(page.locator('[data-wf-open="time"]')).toContainText('今天');
});
