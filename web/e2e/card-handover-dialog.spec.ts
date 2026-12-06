// React 卡片交接「視窗」：# 卡號選單可用、送出後伺服器真的換負責人（舊版沒有這個視窗，只跑新版）
import { expect } from '@playwright/test';
import { react, test } from './server';
import { ok, tokenLogin } from './settings-helpers';

test('交接視窗：# 選單插卡號，送出後換負責人', async ({ page, server }) => {
  test.skip(!react, '舊版是卡片抽屜裡的交接分頁，由 card-ref-picker.spec 驗');
  const PJ = '預設專案';
  const boss = await ok(server, null, '/api/join', 'POST', { name: '林小安', role: 'PO' });
  const token = boss.token as string;
  const x = 'x';
  const made = await ok(server, token, '/api/my-ais', 'POST', {
    projects: [PJ],
    ...{ roleKey: 'PG', role: 'PG', name: '開發助手' },
    ...{ duties: x, style: x, autonomy: x, mustConfirm: x, handoff: x },
  });
  const card = async (requestId: string, title: string, ownerId?: string) =>
    (await ok(server, token, '/api/cards', 'POST', {
      requestId,
      project: PJ,
      reason: 'r',
      title,
      ...(ownerId ? { ownerId } : {}),
    })) as {
      cardId: string;
    };
  const other = await card('chd_1', 'Login failure');
  const mine = await card(
    'chd_2',
    '要交出去的卡',
    (boss.participant as { participantId: string }).participantId,
  );

  await page.goto(`${server.url}/login`);
  await tokenLogin(page, server, token, `/p/main/work#card/${mine.cardId}`);
  await page.locator('#card-drawer [data-act="compose-open"]').click();
  await page.locator('#card-drawer [data-cmode="handover"]').click();
  await page.locator('#card-drawer [data-ho-to]').selectOption(made.participantId as string);
  const progress = page.locator(`#card-drawer [data-cdraft="h:${mine.cardId}"]`);
  await progress.pressSequentially('做到一半 #Login');
  await expect(page.getByRole('option', { name: /Login failure/ })).toBeVisible();
  await progress.press('Enter');
  await expect(progress).toHaveValue(new RegExp(other.cardId));
  await page.locator(`#card-drawer [data-cdraft="hn:${mine.cardId}"]`).fill('接著測');
  await page.locator('#card-drawer [data-act="ho-go"]').click();
  await expect
    .poll(async () => (await ok(server, token, `/api/cards/${mine.cardId}`)).owner?.participantId)
    .toBe(made.participantId);
});
