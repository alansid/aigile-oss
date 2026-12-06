// 原 scripts/skill-pack-ui-test.js：上傳技能包（zip，含一張圖）→ 卡片列出技能數、會執行的腳本、測試資料、略過的檔
// → 上架 → 詳情顯示技能包內容、其他檔打開才畫 → 我的 AI 標技能包、寫啟動參數；手機 375 不橫向捲動
import { expect } from '@playwright/test';
import {
  join,
  makeAi,
  openAiSkills,
  openLibrary,
  openUpload,
  pickZip,
  skillCard,
  zip,
} from './skill-helpers';
import { test } from './server';
import { noHScroll, ok, tokenLogin } from './settings-helpers';

// 外面多包一層資料夾（像從 GitHub 下載的）
const pack = zip('demo-pack.zip', [
  ['demo-pack/.claude-plugin/plugin.json', JSON.stringify({ name: 'demo-pack', description: '示範技能包' })],
  ['demo-pack/skills/alpha/SKILL.md', '---\nname: alpha\ndescription: 第一個\n---\nalpha\n'],
  ['demo-pack/skills/beta/SKILL.md', '---\nname: beta\ndescription: 第二個\n---\n讀 skills/alpha/SKILL.md\n'],
  ['demo-pack/skills/beta/scripts/run.mjs', '#!/usr/bin/env node\n// 把清單排好印出來\nconsole.log(1)\n'],
  ['demo-pack/skills/beta/scripts/test/corpus/case.out', '測試資料\n'],
  ['demo-pack/agents/helper.md', '---\nname: helper\n---\n幫手\n'],
  ['demo-pack/docs/images/logo.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0, 1, 0xff])],
]);

test('技能包：上傳前的摘要、上架、詳情與我的 AI', async ({ page, server }) => {
  test.setTimeout(90_000);
  const boss = (await join(server, '林志明')).token;
  const pg = await makeAi(server, boss, '程式助手');
  await tokenLogin(page, server, boss);

  // 1. 手機 375：卡片內容、沒有橫向捲動
  await page.setViewportSize({ width: 375, height: 860 });
  await openLibrary(page, server);
  await openUpload(page);
  await pickZip(page, pack);
  await expect(page.locator('.sk-up-name')).toHaveText('demo-pack');
  await expect(page.locator('.sk-up-head')).toContainText('技能包');
  await expect(page.locator('.sk-up-meta')).toContainText('讀自 .claude-plugin/plugin.json · 文字 6 個檔');
  for (const text of [
    '技能 2 個、agent 1 個',
    '會執行的腳本 1 個',
    '測試資料 1 個（不會執行）',
    '略過非文字檔 1 個',
  ])
    await expect(page.locator('.sk-up-tags')).toContainText(text);
  await expect(page.locator('.sk-runs li')).toContainText('skills/beta/scripts/run.mjs');
  await expect(page.locator('.sk-runs li')).toContainText('把清單排好印出來');
  await expect(page.locator('.sk-skip')).toContainText('docs/images/logo.jpg');
  expect(await noHScroll(page)).toBe(true);
  expect(await page.locator('.modal.sk-up').evaluate(m => m.scrollWidth <= m.clientWidth + 1)).toBe(true);

  // 發給指定 AI → 上架（管理員含腳本直接上架）
  await page.locator('.modal.sk-up [data-sk-mode="ais"]').click();
  await page.locator(`.modal.sk-up [data-sk-ai="${pg}"]`).click();
  await expect(page.locator('.sk-up-note')).toHaveText('含腳本，你能直接上架；每台電腦還要 AI 主人允許才裝');
  await page.locator('[data-sksend]').click();
  await expect(page.locator('.sk-ok')).toContainText('demo-pack');
  const lib = (await ok(server, boss, '/api/skills')).items.find(
    (s: { name: string }) => s.name === 'demo-pack',
  );
  expect([lib.kind, lib.pack.files, lib.aiIds]).toEqual(['pack', 6, [pg]]);

  // 2. 桌機：清單標技能包；詳情顯示內容與會執行的腳本；其他檔打開才畫
  await page.setViewportSize({ width: 1280, height: 900 });
  await openLibrary(page, server);
  const card = skillCard(page, 'demo-pack');
  await expect(card).toContainText('技能包 · 2 個技能');
  await card.click();
  const drawer = page.locator('.sk-drawer');
  await expect(drawer.locator('[data-sk-lazy]')).toBeAttached();
  await expect(drawer).toContainText(
    '技能 2 個、agent 1 個 · 文字 6 個檔 · 會執行的腳本 1 個 · 測試資料 1 個',
  );
  await expect(drawer).toContainText('把清單排好印出來');
  await expect(drawer.locator('.sk-lazy .sk-file')).toHaveCount(0);
  await drawer.locator('[data-sk-lazy] > summary').click();
  await expect(drawer.locator('.sk-lazy .sk-file')).toHaveCount(5);
  await drawer.locator('[data-skx]').click();
  await expect(drawer).toHaveCount(0);

  // 3. 我的 AI › 技能：標技能包、寫啟動參數
  await page.goto(`${server.url}/my-ai`);
  const skills = await openAiSkills(page, pg);
  await expect(skills.locator('.sk-row')).toContainText('demo-pack');
  await expect(skills.locator('.sk-row .pill-tag.blue')).toHaveText('技能包');
  await expect(skills.locator('.sk-pack-note')).toContainText(
    /claude --plugin-dir "<AI 的工作資料夾>\\\.aigile\\PG_[A-Z0-9]+\\plugins"/,
  );
});
