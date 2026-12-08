// 新增卡片彈窗：負責人只列所選專案的非唯讀成員（含 AI），未選專案時禁用，換專案不在新專案則清空
import { expect } from '@playwright/test';
import { call } from './board-helpers';
import { ok, tokenLogin } from './settings-helpers';
import { react, test } from './server';

test('new card modal filters owner options by selected project and excludes read-only members', async ({
  page,
  server,
}) => {
  test.skip(!react, 'React only');

  const admin = (await ok(server, null, '/api/join', 'POST', { name: '劉昱志', role: 'PO' })) as {
    token: string;
    participant: { participantId: string };
  };
  const projOnlyA = (await ok(server, null, '/api/join', 'POST', { name: '專案甲成員', role: 'PG' })) as {
    participant: { participantId: string };
  };
  const readOnlyA = (await ok(server, null, '/api/join', 'POST', { name: '唯讀成員', role: 'QA' })) as {
    participant: { participantId: string };
  };
  const projOnlyB = (await ok(server, null, '/api/join', 'POST', { name: '專案乙成員', role: 'UX' })) as {
    participant: { participantId: string };
  };
  const aiA = (await ok(server, admin.token, '/api/my-ais', 'POST', {
    name: '甲專案助手',
    roleKey: 'PG',
    role: '程式開發',
    projects: ['預設專案'],
    duties: '開發',
    style: '簡潔',
    autonomy: '依規則',
    mustConfirm: '無',
    handoff: '交給下一個',
  })) as { token: string };
  expect(aiA.token).toBeTruthy();

  const pjA = encodeURIComponent('預設專案');
  const pjB = encodeURIComponent('第二專案');
  await call(server, admin.token, `/api/projects/${pjA}/members`, 'POST', {
    participantIds: [projOnlyA.participant.participantId, readOnlyA.participant.participantId],
  });
  await call(server, admin.token, `/api/projects/${pjB}/members`, 'POST', {
    participantIds: [projOnlyB.participant.participantId],
  });
  await call(server, admin.token, '/api/members/matrix', 'PUT', {
    changes: [{ id: readOnlyA.participant.participantId, readOnlyIn: ['預設專案'] }],
  });

  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'zh'));
  await tokenLogin(page, server, admin.token, '/p/main/work');
  await expect(page.locator('#work-body')).toBeVisible();

  // 開啟新增卡片彈窗
  await page.locator('[data-tb-card-new]').click();
  const modal = page.getByTestId('new-card-form');
  await expect(modal).toBeVisible();
  const ownerSelect = modal.getByRole('button', { name: /^負責人/ });
  const projectSelect = modal.getByRole('button', { name: /^專案/ });

  // 預設在「預設專案」：有專案甲成員與甲專案助手，沒有唯讀成員、沒有專案乙成員
  await expect(ownerSelect).toBeEnabled();
  await ownerSelect.click();
  await expect(page.getByRole('option', { name: /專案甲成員/ })).toBeVisible();
  await expect(page.getByRole('option', { name: /甲專案助手/ })).toBeVisible();
  await expect(page.getByRole('option', { name: /唯讀成員/ })).toHaveCount(0);
  await expect(page.getByRole('option', { name: /專案乙成員/ })).toHaveCount(0);

  // 選取「專案甲成員」後切換到「請選擇專案」，負責人清空並禁用
  await page.getByRole('option', { name: /專案甲成員/ }).click();
  await expect(ownerSelect).toContainText('專案甲成員');

  await projectSelect.click();
  await page.getByRole('option', { name: '請選擇專案' }).click();
  await expect(ownerSelect).toBeDisabled();
  await expect(ownerSelect).toContainText('未指派');

  // 切回「預設專案」選「專案甲成員」，再切換到「第二專案」，負責人清空為「未指派」
  await projectSelect.click();
  await page.getByRole('option', { name: '預設專案' }).click();
  await ownerSelect.click();
  await page.getByRole('option', { name: /專案甲成員/ }).click();
  await expect(ownerSelect).toContainText('專案甲成員');

  await projectSelect.click();
  await page.getByRole('option', { name: '第二專案' }).click();
  await expect(ownerSelect).toContainText('未指派');
  await ownerSelect.click();
  await expect(page.getByRole('option', { name: /專案乙成員/ })).toBeVisible();
  await expect(page.getByRole('option', { name: /專案甲成員/ })).toHaveCount(0);
});
