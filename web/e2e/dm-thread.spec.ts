// 私訊超過一頁（伺服器一次給 50 則、從舊到新）：最新的要看得到（舊版 public/ 與新版 dist/ 共跑）
import { expect } from '@playwright/test';
import { test } from './server';
import { ok, tokenLogin } from './settings-helpers';
import { aiToken } from './skill-helpers';

test('私訊超過 50 則：打開後看得到最新的角色提案', async ({ page, server }) => {
  const boss = (await ok(server, null, '/api/join', 'POST', { name: '劉昱志', role: 'PO' })).token;
  const x = 'x';
  const made = await ok(server, boss, '/api/my-ais', 'POST', {
    projects: ['預設專案'],
    ...{
      roleKey: 'PG',
      role: 'PG',
      name: '劉的PG',
      duties: x,
      style: x,
      autonomy: x,
      mustConfirm: x,
      handoff: x,
    },
  });
  const aiId = made.participantId as string;
  const ai = aiToken(server, aiId);
  await ok(server, boss, `/api/projects/${encodeURIComponent('預設專案')}/dm`, 'PUT', { on: true });
  for (let i = 1; i <= 55; i++)
    await ok(server, boss, '/api/dm', 'POST', { aiId, text: `第 ${i} 句`, requestId: `r${i}` });
  const proposal = await ok(server, ai, '/api/role-proposals', 'POST', {
    project: '預設專案',
    ...{ role: '測試與發布', key: 'REL', duties: x, style: x, autonomy: x, mustConfirm: x, handoff: x },
    requestId: 'p1',
  });

  await tokenLogin(page, server, boss, '/p/main/messages');
  await page.locator('[data-dm-toggle]:visible').first().click();
  await page.locator(`#dm-panel [data-dm-open="${aiId}"]`).click();
  // 舊版第二頁要等下一次輪詢（10 秒）
  await expect(page.locator(`#dm-list [data-rp-card="${proposal.proposalId}"]`)).toBeInViewport({
    timeout: 20_000,
  });
});
