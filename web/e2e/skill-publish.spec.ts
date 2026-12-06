// 技能上傳、套用範本、上傳新版本（舊版與新版共跑）
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { call, openApp, setup } from './board-helpers';
import { test } from './server';

const SKILLS = '/api/projects/' + encodeURIComponent('預設專案') + '/skills';
const skill = (body: string) => `---\nname: hello-skill\ndescription: 打招呼\n---\n${body}\n`;

test('上傳資料夾上架，再從技能詳情上傳第 2 版', async ({ page, server }, info) => {
  const s = await setup(server);
  const dir = (text: string, name: string) => {
    const root = join(info.outputDir, name, 'hello-skill');
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'SKILL.md'), skill(text));
    return root;
  };
  const first = await call(server, s.token, SKILLS, 'POST', {
    files: [{ path: 'SKILL.md', text: skill('第一版') }],
    roles: [],
  });
  expect(first.version).toBe(1);

  await openApp(page, server, '/my-ai');
  // 舊版與 React 的按鈕外框不同，直接觸發點擊
  await page
    .getByText('技能庫 ›')
    .first()
    .evaluate(el => (el as HTMLElement).click());
  await page.getByText('hello-skill').first().click();
  await page.locator('[data-skup]').last().click();
  const input = page.locator('input[webkitdirectory]');
  await input.setInputFiles(dir('第二版', 'v2'));
  await expect(page.locator('.sk-up-card')).toContainText('hello-skill');
  await page.locator('[data-sksend]').click();
  await expect(page.locator('.sk-ok')).toContainText('2');
  await expect
    .poll(async () => {
      const list = await call(server, s.token, SKILLS);
      return (list.items as { name: string; version: number }[]).find(x => x.name === 'hello-skill')?.version;
    })
    .toBe(2);
});

test('技能庫套用範本：從「新增技能」套用後上架', async ({ page, server }) => {
  const s = await setup(server);
  await openApp(page, server, '/my-ai');
  await page
    .getByText('技能庫 ›')
    .first()
    .evaluate(el => (el as HTMLElement).click());
  await page.locator('.sk-bar [data-sknew]').click();
  await page.locator('.modal.sk-new [data-sktpl]').first().click();
  await expect(page.locator('.sk-ap-text')).toHaveValue(/^---/);
  await page.locator('[data-sksend]').click();
  await expect(page.locator('.sk-ok')).toContainText('已上架');
  const list = await call(server, s.token, SKILLS);
  expect((list.items as unknown[]).length).toBe(1);
});
