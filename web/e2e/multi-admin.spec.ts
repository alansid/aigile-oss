import { expect } from '@playwright/test';
import { openApp, setup } from './board-helpers';
import { admin, react, test } from './server';

// 多位管理員只做在 React；舊版畫面（WEB 空）還有「交接管理員」，不跑
test.skip(!react, 'React only');

// PLAT-736：管理員可以增加管理員（取代「交接管理員」）
test('an admin can make and remove other admins; the last one cannot be removed', async ({
  page,
  server,
}) => {
  await setup(server);
  const other = (
    await server.post('/api/join', {
      name: '林小華',
      role: 'PG',
      username: 'lin.hua',
      password: 'password-456',
      passwordAgain: 'password-456',
    })
  ).participant.participantId as string;
  await page.setViewportSize({ width: 1280, height: 860 });
  await openApp(page, server, '/admin/accounts');
  const table = page.locator('table.adm-acc');
  // 沒有「交接管理員」，每位人類一顆；AI 那列寫不能當管理員
  await expect(table).not.toContainText('交接管理員');
  await expect(table).toContainText('AI 不能當管理員');
  // 只有一位管理員：自己的「取消管理員…」灰掉、寫原因
  const revokeMe = table.locator('[data-adm-revoke]');
  await expect(revokeMe).toBeDisabled();
  await expect(table).toContainText('群組至少要有一位管理員');
  // 設為管理員：確認 → 再驗證 → 生效
  await table.locator(`[data-adm-grant="${other}"]`).click();
  await page.locator('[data-testid="confirm-ok"]').click();
  const reauth = page.locator('#device-reauth');
  // isVisible() 不會等：再驗證框晚一點才跳出來時會被當成沒有，這裡要等它出現
  await expect(reauth).toBeVisible();
  await reauth.locator('input[type="password"]').fill(admin.password);
  await reauth.locator('input[type="password"]').press('Enter');
  await expect(table.locator(`[data-adm-revoke="${other}"]`)).toBeVisible();
  await expect(table.locator('[data-adm-revoke]')).toHaveCount(2);
  await expect(table.locator('[data-adm-revoke]:disabled')).toHaveCount(0);
  // 兩位管理員後，取消對方
  await table.locator(`[data-adm-revoke="${other}"]`).click();
  await page.locator('[data-testid="confirm-ok"]').click();
  await expect(table.locator(`[data-adm-grant="${other}"]`)).toBeVisible();
  await expect(table.locator('[data-adm-revoke]')).toHaveCount(1);
  await expect(table.locator('[data-adm-revoke]')).toBeDisabled();
});
