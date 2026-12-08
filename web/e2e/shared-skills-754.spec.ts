// PLAT-754：平台共用技能區——管理員的「平台共用」分頁、專案「從共用區選用」兩步、引用標示、複製成專案技能
import { expect } from '@playwright/test';
import { join, makeAi, skillCard, skillFiles } from './skill-helpers';
import { react, test } from './server';
import { ok, tokenLogin } from './settings-helpers';

test.skip(!react, 'React only');

test('沒有共用技能：專案技能頁照舊，後台「平台共用」分頁是空狀態', async ({ page, server }) => {
  const boss = (await join(server, '林志明')).token;
  await makeAi(server, boss, 'PG一號');
  await tokenLogin(page, server, boss, '/admin/skills');
  const view = page.locator('.sk-view');
  await expect(view.locator('[data-sknew]')).toBeVisible();
  await expect(view.locator('[data-skpick]')).toHaveCount(0);
  await view.locator('[data-sk-tab="shared"]').click();
  await expect(page.getByTestId('shared-empty')).toContainText('還沒有共用技能');
});

test('共用技能：後台分頁、選用兩步、引用標示、複製成專案技能', async ({ page, server }) => {
  test.setTimeout(90_000);
  const boss = (await join(server, '林志明')).token;
  await makeAi(server, boss, 'PG一號');
  await ok(server, boss, '/api/skills/shared', 'POST', { files: skillFiles('house-style') });
  await ok(server, boss, '/api/skills/shared', 'POST', { files: skillFiles('commit-style') });
  await page.setViewportSize({ width: 1280, height: 860 });
  await tokenLogin(page, server, boss, '/admin/skills');
  const view = page.locator('.sk-view');

  // 後台「平台共用」分頁：兩張共用卡、標「共用」、被 0 個專案選用
  await view.locator('[data-sk-tab="shared"]').click();
  await expect(skillCard(page, 'house-style')).toContainText('共用');
  await expect(skillCard(page, 'house-style')).toContainText('被 0 個專案選用');
  await expect(view.locator('[data-sk-tab="shared"]')).toContainText('2');
  await view.locator('[data-sk-tab="projects"]').click();

  // 專案技能頁：從共用區選用（先挑技能，再選發給誰）
  await view.locator('[data-sknew]').waitFor();
  await view.locator('[data-skpick]').click();
  const picker = page.getByTestId('shared-picker');
  await expect(picker).toContainText('house-style');
  await picker.locator('[data-sk-pick="house-style"] [data-sk-pick-btn]').click();
  await expect(page.locator('.modal')).toContainText('發給誰');
  await page.locator('[data-sk-use]').click();
  await expect(skillCard(page, 'house-style').getByTestId('skill-from-shared')).toContainText(
    '來自平台共用 v1',
  );

  // 再開選用清單：已選用的標「已選用」不能再按
  await view.locator('[data-skpick]').click();
  await expect(page.locator('[data-sk-pick="house-style"]')).toContainText('已選用');
  await expect(page.locator('[data-sk-pick="house-style"] [data-sk-pick-btn]')).toHaveCount(0);
  await page.locator('[data-skcancel]').click();

  // 詳情：引用說明、複製成專案技能
  await skillCard(page, 'house-style').click();
  await expect(page.getByTestId('skill-shared-note')).toContainText('共用區更新時這個專案會自動拿新版');
  await page.locator('[data-skcopy]').click();
  await page.getByRole('button', { name: '複製', exact: true }).click();
  await expect(skillCard(page, 'house-style').getByTestId('skill-from-shared')).toHaveCount(0);
  await expect(skillCard(page, 'house-style')).toBeVisible();
});

test('新增技能可選「全平台共用」，英文介面沒有中文', async ({ page, server }) => {
  const boss = (await join(server, '林志明')).token;
  await page.addInitScript(() => localStorage.setItem('aigile-lang', 'en'));
  await ok(server, boss, '/api/skills/shared', 'POST', { files: skillFiles('house-style') });
  await tokenLogin(page, server, boss, '/admin/skills');
  const view = page.locator('.sk-view');
  await view.locator('[data-sk-tab="shared"]').click();
  await expect(view.getByTestId('shared-library')).toContainText('Add a shared skill');
  await view.locator('[data-sk-tab="projects"]').click();
  await view.locator('[data-sknew]').click();
  await page.locator('[data-sk-where-shared]').check();
  await expect(page.getByTestId('skill-where')).toContainText('A platform admin approves it');
  await page.locator('[data-sknew-shared]').click();
  await expect(page.locator('.modal')).toContainText('Upload a shared skill');
});
