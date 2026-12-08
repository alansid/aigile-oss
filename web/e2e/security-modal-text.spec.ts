import { expect } from '@playwright/test';
import { call, openApp, setup } from './board-helpers';
import { test } from './server';

test('確認視窗中的成員名稱當文字顯示', async ({ page, server }) => {
  const { token } = await setup(server);
  const name = '<b>測試</b>&';
  const other = await server.post('/api/join', { name, role: 'PG' });
  const project = await call<{ id: string }>(server, token, '/api/projects', 'POST', {
    name: '安全測試專案',
  });
  await openApp(page, server, '/admin/accounts');
  await page.locator(`[data-adm-grant="${other.participant.participantId}"]`).click();
  const title = page.locator('.confirm-root h2');
  await expect(title).toContainText(name);
  await expect(title.locator('b')).toHaveCount(0);
  await page.getByTestId('confirm-cancel').click();
  await page.goto(server.url + '/members');
  await page.locator('[data-pm-view=byMember]').click();
  await page.locator(`[data-pm-mem="${other.participant.participantId}"]`).click();
  await page.locator('[data-pm-addopen]').click();
  await page.locator(`[data-pm-addp="${project.id}"]`).click();
  await page.locator('[data-pm-act=save]').click();
  const impact = page.locator('.pm-impact');
  await expect(impact).toContainText(name);
  await expect(impact.locator('b')).toHaveCount(0);
});
