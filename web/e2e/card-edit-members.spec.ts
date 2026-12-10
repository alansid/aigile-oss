// 編輯卡片的「負責人」「等誰」只列這張卡專案的成員；原本是別專案的人照樣顯示並標明
import { expect, type Page } from '@playwright/test';
import { call, openApp, requestId, setup, sql } from './board-helpers';
import { test } from './server';

const field = (page: Page, label: string) => page.locator(`#card-edit button[aria-label^="${label}"]`);
const option = (page: Page, id: string) => page.locator(`.ui-sel-pop [role="option"][data-value="${id}"]`);

test('編輯卡片只列同專案成員，別專案的原負責人標明可改掉', async ({ page, server }) => {
  const s = await setup(server);
  const join = async (name: string, project: string) => {
    const r = await call(server, s.token, '/api/join', 'POST', { name, role: 'PG' });
    const id = r.participant.participantId as string;
    await call(server, s.token, `/api/participants/${id}/projects`, 'PUT', { projects: [project] });
    return id;
  };
  const inside = await join('同專案的人', '預設專案');
  const outside = await join('別專案的人', '第二專案');
  const card = (
    await call(server, s.token, '/api/cards', 'POST', {
      requestId: requestId(),
      project: '預設專案',
      title: '選人的卡',
      type: '工作',
    })
  ).cardId as string;

  await page.setViewportSize({ width: 1280, height: 860 });
  await openApp(page, server, '/p/main/work');
  await page.locator('[data-view="B"]:visible').click();
  const edit = async () => {
    await page.locator(`.ctile[data-card="${card}"]`).click();
    await page.locator('#card-drawer [data-act="edit"]').first().click();
  };

  await edit();
  for (const label of ['負責人', '等誰']) {
    await field(page, label).click();
    await expect(option(page, inside)).toHaveCount(1);
    await expect(option(page, s.aiId)).toHaveCount(1);
    await expect(option(page, outside)).toHaveCount(0);
    await page.keyboard.press('Escape');
  }

  // 原本的負責人已經不在這個專案（直接改暫存庫做出這個狀態）
  sql(server, 'UPDATE cards SET owner_id = ? WHERE title = ?', outside, '選人的卡');
  await page.goto(server.url + '/p/main/work');
  await page.locator('[data-view="B"]:visible').click();
  await edit();
  await expect(field(page, '負責人')).toContainText('別專案的人（不在這個專案）');
  await field(page, '負責人').click();
  await option(page, inside).click();
  await page.locator('[data-testid="card-edit-save"]').click();
  await expect
    .poll(async () => (await call(server, s.token, `/api/cards/${card}`)).owner?.participantId)
    .toBe(inside);
});
