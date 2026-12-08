// 專案設定「成員名單」重新設計：人類／AI 分組、固定欄寬、一般｜唯讀切換、劃線移除＋還原、sticky 儲存列、深淺色與窄版
import path from 'node:path';
import { expect } from '@playwright/test';
import { call } from './board-helpers';
import { noHScroll, ok, tokenLogin } from './settings-helpers';
import { react, test } from './server';

test('membership redesign: groups, alignment, read-only switch, strike-undo, sticky save bar, dark/en & narrow', async ({
  page,
  server,
}) => {
  test.skip(!react, 'React only');

  const admin = (await ok(server, null, '/api/join', 'POST', { name: '劉昱志', role: 'PO' })) as {
    token: string;
    participant: { participantId: string };
  };
  const member = (await ok(server, null, '/api/join', 'POST', { name: '吳欣昌', role: 'UX' })) as {
    token: string;
    participant: { participantId: string };
  };
  const extra = (await ok(server, null, '/api/join', 'POST', { name: '陳大文', role: 'QA' })) as {
    token: string;
    participant: { participantId: string };
  };
  const longAi = (await ok(server, admin.token, '/api/my-ais', 'POST', {
    name: '昱志血汗勞工的程式開發助手超長名字測試',
    roleKey: 'PG',
    role: '程式開發',
    projects: ['預設專案'],
    duties: '開發',
    style: '簡潔',
    autonomy: '依規則',
    mustConfirm: '無',
    handoff: '交給下一個',
  })) as { token: string };
  const removableAi = (await ok(server, admin.token, '/api/my-ais', 'POST', {
    name: 'ScrumMaster',
    roleKey: 'PG',
    role: '程式開發',
    projects: ['預設專案', '第二專案'],
    duties: '協調',
    style: '簡潔',
    autonomy: '依規則',
    mustConfirm: '無',
    handoff: '交給下一個',
  })) as { token: string };

  const memberId = member.participant.participantId;
  const extraId = extra.participant.participantId;
  const longAiId = ((await ok(server, longAi.token, '/api/me')) as { participantId: string }).participantId;
  const removableAiId = ((await ok(server, removableAi.token, '/api/me')) as { participantId: string })
    .participantId;
  const pjEncoded = encodeURIComponent('預設專案');
  await call(server, admin.token, `/api/projects/${pjEncoded}/members`, 'POST', {
    participantIds: [memberId],
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'zh'));
  await tokenLogin(page, server, admin.token, '/p/main/settings/membership');

  // 兩個分組：人類在前、AI 在後
  const groups = page.locator('.sm-group');
  await expect(groups).toHaveCount(2);
  await expect(groups.nth(0).locator('.sm-group-head')).toContainText('人類');
  await expect(groups.nth(1).locator('.sm-group-head')).toContainText('AI');

  // 長名字單行省略，角色欄仍垂直對齊
  const adminRoleBox = await page
    .locator(`[data-member-row="${admin.participant.participantId}"] .sm-role`)
    .boundingBox();
  const longAiRoleBox = await page.locator(`[data-member-row="${longAiId}"] .sm-role`).boundingBox();
  expect(adminRoleBox && longAiRoleBox).toBeTruthy();
  expect(Math.abs(adminRoleBox!.x - longAiRoleBox!.x)).toBeLessThan(2);

  // 只屬於本專案的 AI 顯示鎖定原因；可移除的 AI 顯示移除鈕
  await expect(page.locator(`[data-member-row="${longAiId}"] .sm-lock`)).toContainText('只屬於本專案');
  const smRow = page.locator(`[data-member-row="${removableAiId}"]`);
  await expect(smRow.getByRole('button', { name: '移除' })).toBeVisible();

  // 切換唯讀＋按移除（劃線＋還原，不立刻消失）＋左上加入成員選單
  await page.locator(`[data-membership-ro="${memberId}"]`).click();
  await expect(page.locator(`[data-member-row="${memberId}"]`)).toHaveClass(/is-changed/);
  await smRow.getByRole('button', { name: '移除' }).click();
  await expect(smRow).toHaveClass(/is-removed/);
  await expect(smRow.getByRole('button', { name: '還原' })).toBeVisible();

  // 儲存列出現，sticky 且不蓋住最後一列
  const saveBar = page.locator('#project-settings-save');
  await expect(saveBar).toBeVisible();
  await expect(saveBar).toContainText('2 項變更尚未儲存');
  expect(await noHScroll(page)).toBe(true);

  if (process.env.SHOT_DIR) {
    await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'plat762-zh-light-dirty.png') });
  }

  // 右上加入成員
  await page.locator('[data-sm-add]').click();
  await page.getByRole('menuitem', { name: '陳大文' }).click();
  await expect(page.locator(`[data-member-row="${extraId}"]`)).toBeVisible();

  // 儲存後，ScrumMaster 真正移出，吳欣昌為唯讀，陳大文留在名單內，儲存列消失
  await page.locator('[data-settings-save]').click();
  await expect(saveBar).toHaveCount(0);
  await expect(smRow).toHaveCount(0);
  await expect(page.locator(`[data-membership-ro="${memberId}"]`)).toHaveAttribute('aria-pressed', 'true');

  // 英文深色 1280px 驗證
  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'en'));
  await page.reload();
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await expect(groups.nth(0).locator('.sm-group-head')).toContainText('People');
  await expect(page.locator(`[data-member-row="${longAiId}"] .sm-lock`)).toContainText(
    'Only in this project',
  );
  expect(await noHScroll(page)).toBe(true);
  if (process.env.SHOT_DIR) {
    await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'plat762-en-dark.png') });
  }

  // 窄版 < 900px 雙行卡片、無水平捲軸
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await noHScroll(page)).toBe(true);

  // 非修改權限成員只看得到靜態唯讀標籤，看不到切換／移除／加入成員／儲存列
  await page.setViewportSize({ width: 1280, height: 800 });
  await tokenLogin(page, server, member.token, '/p/main/settings/membership');
  await expect(page.locator('[data-sm-add]')).toHaveCount(0);
  await expect(page.locator(`[data-membership-ro="${memberId}"]`)).toHaveCount(0);
  await expect(page.locator(`[data-member-row="${memberId}"] .sm-ro-tag`)).toBeVisible();
});
