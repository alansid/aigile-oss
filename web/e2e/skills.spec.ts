// 原 scripts/skills-ui-test.js 的畫面部分：技能庫的篩選、卡片、待核准黃條、詳情差異與核准、版面（zip 解析在 skill-upload.spec.ts）
import { expect } from '@playwright/test';
import { join, makeAi, publish, skillCard } from './skill-helpers';
import { test, type Server } from './server';
import { ok, tokenLogin } from './settings-helpers';

async function seed(server: Server) {
  const boss = (await join(server, '林志明')).token;
  await makeAi(server, boss, '程式助手');
  await publish(server, boss, '預設專案', 'plat-rules');
  const wang = await join(server, '王小明', 'UX');
  await ok(server, boss, `/api/participants/${wang.participant.participantId}/projects`, 'PUT', {
    projects: ['預設專案'],
  });
  // 一般成員上傳含腳本的第 2 版：等核准
  const v2 = await ok(server, wang.token, `/api/projects/${encodeURIComponent('預設專案')}/skills`, 'POST', {
    files: [
      { path: 'SKILL.md', text: '---\nname: plat-rules\ndescription: 第二版\n---\n新規則\n' },
      { path: 'scripts/run.sh', text: 'echo hi\n' },
    ],
  });
  expect(v2.status).toBe('pending');
  return { boss, skillId: v2.skillId as string };
}

test('技能庫版面：清單只讀一支 API、黃條、卡片欄寬、手機一欄', async ({ page, server }) => {
  const { boss } = await seed(server);
  const perProject: string[] = [];
  page.on('request', r => {
    if (r.method() === 'GET' && /\/api\/projects\/[^/]+\/skills/.test(r.url())) perProject.push(r.url());
  });
  await tokenLogin(page, server, boss, '/admin/skills');
  const view = page.locator('.sk-view');
  await expect(view.locator('.sk-card')).not.toHaveCount(0);
  await expect(view.locator('.sk-chip').first()).toBeVisible();
  await expect(view.locator('.sk-card .sk-meter').first()).toBeAttached();
  await expect(view.locator('[data-sknew]')).toContainText('＋ 新增技能');
  await expect(page.locator('.pm-tab-skills .sk-view, .adm-sec-skills .sk-view').first()).toHaveCSS(
    'padding-top',
    '22px',
  );
  await expect(view.locator('.sk-grid')).toHaveCSS('row-gap', '14px');
  expect(perProject).toEqual([]);

  await expect(view.locator('.sk-alert')).toContainText('1 個技能等你核准上架');
  await expect(view.locator('.sk-alert').getByRole('button', { name: '看腳本並核准' })).toBeVisible();
  await expect(view.locator('.sk-card').filter({ hasText: 'v2' })).toContainText('等上架核准');
  await expect(view.locator('.sk-card').filter({ hasText: 'v2' })).toContainText('上架後才會發給 AI');
  await expect(view.locator('.sk-intro')).toContainText('技能是給 AI 的做事說明書。');
  await view.locator('[data-sk-intro-x]').click();
  await expect(view.locator('.sk-intro')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      view.locator('.sk-grid').evaluate(g => getComputedStyle(g).gridTemplateColumns.split(' ').length),
    )
    .toBe(1);
});

test('技能詳情抽屜：跟上一版的差異、看過後核准、手機全螢幕', async ({ page, server }) => {
  const { boss, skillId } = await seed(server);
  await tokenLogin(page, server, boss, '/admin/skills');
  await expect(page.locator('.pm-tab-skills .sk-view')).toHaveCSS('padding-top', '22px');
  await skillCard(page, 'plat-rules').filter({ hasText: 'v2' }).click();
  const drawer = page.locator('.sk-drawer');
  await expect(drawer).toContainText('看過全文與差異，核准上架');
  // 跟上一版的差異：改過的檔打開看；腳本預設就開
  await drawer.locator('.sk-file summary').filter({ hasText: 'SKILL.md' }).click();
  await expect(drawer.locator('.sk-add').filter({ hasText: '新規則' })).toBeVisible();
  await expect(drawer.locator('.sk-file').filter({ hasText: 'scripts/run.sh' })).toHaveAttribute('open', '');
  await expect(drawer.getByRole('button', { name: '上傳新版本' })).toBeVisible();
  await expect(drawer.getByRole('button', { name: '下架' })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await drawer.evaluate(d => Math.round(d.getBoundingClientRect().width) - innerWidth)).toBe(0);
  await drawer.getByRole('button', { name: '看過全文與差異，核准上架' }).click();
  await expect.poll(async () => (await ok(server, boss, `/api/skills/${skillId}`)).status).toBe('published');
});

test('空專案卡與「新增技能」視窗：範本照介面語言、套用後上架', async ({ page, server }) => {
  const boss = (await join(server, '林志明')).token;
  const templates = page.waitForRequest(r => r.url().includes('/api/skill-templates?lang=zh'));
  await tokenLogin(page, server, boss, '/admin/skills');
  await templates;
  const view = page.locator('.sk-view');
  await expect(view.locator('.sk-empty')).toContainText('預設專案還沒有技能');
  await expect(view.locator('.sk-empty [data-sktpl]')).toHaveCount(3);
  await view.locator('.sk-bar [data-sknew]').click();
  const dialog = page.locator('.modal.sk-new');
  await expect(dialog).toContainText('新增技能');
  await expect(dialog).toContainText('上傳自己的 SKILL.md');
  await dialog.locator('[data-sknew-all]').click();
  await expect(dialog).toContainText('點一列在右邊看全文');
  await dialog.locator('.sk-new-pv [data-sktpl]').click();
  await expect(page.locator('.sk-ap-text')).toHaveValue(/^---/);
  await page.locator('[data-sksend]').click();
  await expect(page.locator('.sk-ok')).toContainText('已上架');
  await page.locator('[data-sk-fin]').click();
  await expect(view.locator('.sk-card')).toHaveCount(1);
  await expect(view.locator('.sk-card')).toContainText('來自範本');

  await page.evaluate(() => localStorage.setItem('aigile-lang', 'en'));
  const english = page.waitForRequest(r => r.url().includes('/api/skill-templates?lang=en'));
  await page.reload();
  await english;
  await expect(view.locator('.sk-bar [data-sknew]')).toHaveText('+ Add skill');
});

test('我的 AI：列上的選單與技能庫入口', async ({ page, server }) => {
  const { boss } = await seed(server);
  await tokenLogin(page, server, boss, '/my-ai');
  await expect(page.getByText('技能庫 ›').first()).toBeAttached();
  await expect(page.getByRole('button', { name: '＋ 新增 AI' })).toBeVisible();
  await page.getByTestId('ai-more').first().click();
  for (const name of ['重發 Token', '刪除這隻 AI']) await expect(page.getByText(name).first()).toBeVisible();
});
