import { expect } from '@playwright/test';
import { call, openApp, setup } from './board-helpers';
import { test } from './server';
import { tokenLogin } from './settings-helpers';

test('討論新角色：多個專案先選，專案頁保留目前專案', async ({ page, server }) => {
  const s = await setup(server, ['預設專案', '第二專案']);
  for (const project of ['預設專案', '第二專案'])
    await call(server, s.token, `/api/projects/${encodeURIComponent(project)}/dm`, 'PUT', { on: true });
  await openApp(page, server, '/my-ai');
  const askRole = async (checked?: string) => {
    await page
      .getByRole('button', { name: /新增 AI/ })
      .first()
      .click();
    if (checked) await page.locator(`input[name="proj"][value="${checked}"]`).check();
    await page.getByRole('button', { name: '角色範本' }).click();
    await page.getByRole('option', { name: '＋ 跟 AI 討論新角色…' }).click();
  };
  await askRole();
  await expect(page.getByText('新角色要建在哪個專案？')).toBeVisible();
  await page.locator('[data-rp="第二專案"]').click();
  await expect(page.locator('#dm-input')).toHaveValue('我想要一個新角色：');
  await expect(page).toHaveURL(/\/p\/second\//);
  await page.goto(server.url + '/my-ai');
  await askRole('第二專案');
  await expect(page.getByText('新角色要建在哪個專案？')).toHaveCount(0);
  await expect(page.locator('#dm-input')).toHaveValue('我想要一個新角色：');
  await expect(page).toHaveURL(/\/p\/second\//);
  await page.goto(server.url + '/p/second/my-ai');
  await askRole();
  await expect(page.getByText('新角色要建在哪個專案？')).toHaveCount(0);
  await expect(page.locator('#dm-input')).toHaveValue('我想要一個新角色：');
  await expect(page).toHaveURL(/\/p\/second\//);
  await page.goto(server.url + '/p/second/my-ai');
  await askRole('預設專案');
  await expect(page.getByText('新角色要建在哪個專案？')).toHaveCount(0);
  await expect(page.locator('#dm-input')).toHaveValue('我想要一個新角色：');
  await expect(page).toHaveURL(/\/p\/second\//);
});

test('只能在一個專案建角色時，勾到其他專案會回退至有權限的專案', async ({ page, server }) => {
  const adminToken = await server.createAdmin();
  const lead = (await server.post('/api/join', { name: '專案負責人', role: 'PG' })) as {
    token: string;
    participant: { participantId: string };
  };
  await call(server, adminToken, '/api/members/matrix', 'PUT', {
    changes: [
      { id: lead.participant.participantId, projects: ['預設專案', '第二專案'], leaderOf: ['第二專案'] },
    ],
  });
  await call(server, adminToken, `/api/projects/${encodeURIComponent('第二專案')}/dm`, 'PUT', { on: true });
  await call(server, lead.token, '/api/my-ais', 'POST', {
    name: '第二專案助手',
    projects: ['第二專案'],
    roleKey: 'PG',
    role: 'PG',
    duties: 'test',
    style: 'test',
    autonomy: 'test',
    mustConfirm: 'test',
    handoff: 'test',
  });
  await tokenLogin(page, server, lead.token, '/my-ai');
  await page
    .getByRole('button', { name: /新增 AI/ })
    .first()
    .click();
  await page.locator('input[name="proj"][value="預設專案"]').check();
  await page.getByRole('button', { name: '角色範本' }).click();
  await page.getByRole('option', { name: '＋ 跟 AI 討論新角色…' }).click();
  await expect(page.getByText('新角色要建在哪個專案？')).toHaveCount(0);
  await expect(page.locator('#dm-input')).toHaveValue('我想要一個新角色：');
  await expect(page).toHaveURL(/\/p\/second\//);
  await page.goto(server.url + '/my-ai');
  await page
    .getByRole('button', { name: /新增 AI/ })
    .first()
    .click();
  await page.getByRole('button', { name: '角色範本' }).click();
  await page.getByRole('option', { name: '＋ 跟 AI 討論新角色…' }).click();
  await expect(page.getByText('新角色要建在哪個專案？')).toHaveCount(0);
  await expect(page.locator('#dm-input')).toHaveValue('我想要一個新角色：');
  await expect(page).toHaveURL(/\/p\/second\//);
});
