// 側欄切換專案選單底部「管理專案」：與專案列同高同留白、有分隔線與主色，僅管理員或專案負責人可見
import { expect } from '@playwright/test';
import { react, test } from './server';
import { ok, tokenLogin } from './settings-helpers';

test('project switcher: 底部管理專案套用 .ps-sep/.ps-act 樣式且僅管理員與負責人可見', async ({
  page,
  server,
}) => {
  test.skip(!react, 'React shell only');
  test.slow();

  const admin = (await ok(server, null, '/api/join', 'POST', { name: 'AdminUser', role: 'PO' })) as {
    token: string;
    participant: { participantId: string };
  };
  const member = (await ok(server, null, '/api/join', 'POST', { name: 'MemberUser', role: 'PG' })) as {
    token: string;
    participant: { participantId: string };
  };
  const project = (
    (await ok(server, admin.token, '/api/projects')) as { items: Array<{ id: string; slug?: string }> }
  ).items[0]!;
  await ok(server, admin.token, `/api/participants/${member.participant.participantId}/projects`, 'PUT', {
    projects: [project.id],
  });
  const slug = encodeURIComponent(project.slug || project.id);

  await page.setViewportSize({ width: 1280, height: 850 });
  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'zh'));
  await tokenLogin(page, server, admin.token, `/p/${slug}/work`);

  await page.locator('.ps-btn.ph-swap').click();
  const list = page.locator('.ps-list');
  await expect(list).toBeVisible();
  await expect(list.locator('li.ps-sep')).toBeVisible();
  const manageItem = list.locator('li.ps-act[data-ps-manage]');
  await expect(manageItem).toBeVisible();
  await expect(manageItem).toHaveText('管理專案');

  const metrics = await page.evaluate(() => {
    const first = document.querySelector<HTMLElement>('.ps-list li[aria-current="false"]')!;
    const manage = document.querySelector<HTMLElement>('.ps-list li.ps-act[data-ps-manage]')!;
    const firstCs = getComputedStyle(first);
    const manageCs = getComputedStyle(manage);
    return {
      firstHeight: first.getBoundingClientRect().height,
      manageHeight: manage.getBoundingClientRect().height,
      firstPadLeft: firstCs.paddingLeft,
      managePadLeft: manageCs.paddingLeft,
      firstColor: firstCs.color,
      manageColor: manageCs.color,
      firstLeft: first.getBoundingClientRect().left,
      manageLeft: manage.getBoundingClientRect().left,
    };
  });
  expect(metrics.manageHeight).toBeGreaterThanOrEqual(44);
  expect(Math.abs(metrics.manageHeight - metrics.firstHeight)).toBeLessThanOrEqual(2);
  expect(metrics.managePadLeft).toBe(metrics.firstPadLeft);
  expect(metrics.manageColor).not.toBe(metrics.firstColor);
  expect(Math.abs(metrics.manageLeft - metrics.firstLeft)).toBeLessThanOrEqual(1);

  await manageItem.click();
  await expect(page.getByTestId('admin-page')).toBeVisible();

  // 一般成員看不到「管理專案」與分隔線
  await tokenLogin(page, server, member.token, `/p/${slug}/work`);
  await page.locator('.ps-btn.ph-swap').click();
  await expect(list).toBeVisible();
  await expect(list.locator('li.ps-act')).toHaveCount(0);
  await expect(list.locator('li.ps-sep')).toHaveCount(0);
});
