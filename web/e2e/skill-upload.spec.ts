// 原 scripts/skill-upload-ui-test.js：上傳技能視窗的三步、檔案卡片＋檢查標籤、角色膠囊、底部固定一列、手機全螢幕
import { expect, type Route } from '@playwright/test';
import { join, makeAi, openLibrary, openUpload, pickZip, zip } from './skill-helpers';
import { test } from './server';
import { noHScroll, ok, tokenLogin } from './settings-helpers';

const md = (name: string, extra = '', body = '規則') => `---\nname: ${name}\n${extra}---\n${body}\n`;
const good = zip('good.zip', [
  ['SKILL.md', md('pg-new', 'description: 新技能\n')],
  ['templates.md', '範本\n', true],
  // Mac 壓縮的附檔不算
  ['__MACOSX/._x', 'junk'],
  ['.DS_Store', 'junk'],
]);
const bad = zip('bad.zip', [['SKILL.md', md('pg-bad', '', 'AKIAABCDEFGHIJKLMNOP')]]);
const withScript = zip('script.zip', [
  ['SKILL.md', md('pg-run', 'description: 有腳本\n')],
  ['scripts/run.sh', 'echo hi\n'],
]);
const binary = zip('binary.zip', [
  ['wrap/SKILL.md', md('pg-bin', 'description: 有圖\n')],
  ['wrap/logo.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe, 0, 0xc3])],
]);
const post = (url: URL) => /\/api\/projects\/[^/]+\/skills$/.test(url.pathname);

test('上傳技能：檢查、發給誰、失敗與上傳中、一般成員送核准', async ({ page, server }) => {
  test.setTimeout(90_000);
  const boss = (await join(server, '林志明')).token;
  await makeAi(server, boss, 'PG一號');
  await makeAi(server, boss, 'PG二號');
  await makeAi(server, boss, 'UX一號', 'UX');
  await makeAi(server, boss, '第二專案PG', 'PG', ['第二專案']);
  await page.setViewportSize({ width: 375, height: 800 });
  await tokenLogin(page, server, boss);
  await openLibrary(page, server);
  await openUpload(page);
  const modal = page.locator('.modal.sk-up');
  const note = page.locator('.sk-up-note');
  const send = page.locator('[data-sksend]');
  const tags = page.locator('.sk-up-tag');

  // 標題下只留一句；三步；沒選檔案時上架停用
  await expect(modal.locator('.modal-sub')).toHaveText('上架後，選到的 AI 會收到。');
  expect(
    await modal.locator('.sk-up-step').evaluateAll(list => list.map(e => e.firstChild!.textContent!.trim())),
  ).toEqual(['1. 上傳到', '2. 檔案', '3. 發給誰']);
  await expect(modal.locator('.sk-up-sec .field-hint').first()).toContainText(
    'SKILL.md；1 MB 內、只收文字檔',
  );
  await expect(send).toHaveText('上架');
  await expect(send).toBeDisabled();
  await expect(note).toHaveText('先選檔案');

  // 手機 375：全螢幕、底部那列在畫面最下面、沒有橫向捲動
  const fullScreen = () =>
    modal.evaluate(m => {
      const r = m.getBoundingClientRect();
      return [r.top, r.height - innerHeight, r.width - innerWidth].map(Math.round);
    });
  await expect.poll(fullScreen).toEqual([0, 0, 0]);
  const footGap = () =>
    page.locator('.sk-up-foot').evaluate(f => Math.round(innerHeight - f.getBoundingClientRect().bottom));
  expect(await footGap()).toBe(0);
  expect(await noHScroll(page)).toBe(true);

  // 角色膠囊與會裝到幾隻；換專案即時更新
  const count = modal.locator('.sk-to-n');
  const role = (key: string) => modal.locator(`[data-skrole="${key}"]`);
  await expect(count).toHaveText('會裝到 3 隻 AI。');
  await modal.locator('[data-sk-mode="roles"]').click();
  await role('PG').click();
  await expect(role('PG')).toHaveAttribute('aria-pressed', 'true');
  await expect(count).toHaveText('會裝到 2 隻 AI。');
  await role('UX').click();
  await expect(count).toHaveText('會裝到 3 隻 AI。');
  await role('UX').click();
  await expect(count).toHaveText('會裝到 2 隻 AI。');
  await modal.locator('[data-sk-more]').click();
  const rows = await modal
    .locator('.sk-up-role')
    .evaluateAll(list => [
      list.length,
      new Set(list.map(b => Math.round(b.getBoundingClientRect().top))).size,
    ]);
  expect(rows[0]).toBeGreaterThan(4);
  expect(rows[1]).toBeGreaterThan(1);
  const chooseProject = async (name: string) => {
    await modal.locator('.ui-sel-btn').click();
    await page.getByRole('option', { name }).click();
  };
  await chooseProject('第二專案');
  await expect(count).toHaveText('會裝到 1 隻 AI。');
  await chooseProject('預設專案');

  // 檢查沒過：紅色標籤寫原因、上架停用；重新選回到選檔
  await pickZip(page, bad);
  await expect(page.locator('.sk-up-name')).toHaveText('pg-bad');
  await expect(tags.filter({ hasText: '✗ SKILL.md 沒寫 description' })).toHaveClass(/\bbad\b/);
  await expect(tags.filter({ hasText: /^✗ SKILL\.md 裡有像金鑰的內容/ })).toHaveClass(/\bbad\b/);
  await expect(page.locator('.sk-up-tag.bad').first()).toHaveCSS('background-color', 'rgb(254, 226, 226)');
  await expect(send).toBeDisabled();
  await expect(note).toHaveText('檢查沒過，改好再重新選');
  await page.locator('[data-skrepick]').click();
  await expect(page.locator('.sk-up-card')).toHaveCount(0);

  // 外層資料夾去掉；二進位檔在單一技能要擋
  await pickZip(page, binary);
  await expect(page.locator('.sk-up-name')).toHaveText('pg-bin');
  await expect(tags.filter({ hasText: 'logo.png 不是文字檔（技能只收文字）' })).toHaveClass(/\bbad\b/);
  await expect(send).toBeDisabled();
  await page.locator('[data-skrepick]').click();

  // 檢查都過（含 deflate 壓縮；__MACOSX、.DS_Store 略過）
  await pickZip(page, good);
  await expect(page.locator('.sk-up-name')).toHaveText('pg-new');
  await expect(page.locator('.sk-up-meta')).toHaveText(/^讀自 SKILL\.md · 2 個檔 · 1 KB$/);
  await expect(page.locator('[data-skrepick]')).toHaveText('重新選');
  await expect(tags).toHaveText(['✓ 有 SKILL.md', '✓ 純文字，沒有腳本', '✓ 沒看到 Token／金鑰']);
  await expect(page.locator('.sk-up-tag.ok').first()).toHaveCSS('background-color', 'rgb(220, 252, 231)');
  await expect(note).toHaveText('純文字，按下就上架');
  await expect(send).toHaveText('上架');
  await expect(send).toBeEnabled();
  expect(await footGap()).toBe(0);

  // 失敗：錯誤在底部那列上方，按鈕回來
  const error = modal.locator('.sk-up-foot [role="alert"]');
  const fail = (route: Route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 400, json: { error: { code: 'X', message: '測試用的失敗' } } })
      : route.fallback();
  await page.route(post, fail);
  await send.click();
  await expect(error).toHaveText('測試用的失敗');
  expect(
    await error.evaluate(
      e =>
        e.getBoundingClientRect().bottom <=
        document.querySelector('.sk-up-bar')!.getBoundingClientRect().top + 1,
    ),
  ).toBe(true);
  await expect(send).toHaveText('上架');
  await page.unroute(post, fail);

  // 上傳中：「上架中…」停用、先清掉錯誤；成功後換完成畫面、底部那列拿掉
  let release = () => {};
  const held = new Promise<void>(resolve => (release = resolve));
  await page.route(post, async route => {
    if (route.request().method() === 'POST') await held;
    await route.fallback();
  });
  await send.click();
  await expect(send).toHaveText('上架中…');
  await expect(send).toBeDisabled();
  await expect(modal.locator('.sk-up-foot [role="alert"]').filter({ hasText: '測試用的失敗' })).toHaveCount(
    0,
  );
  release();
  await expect(page.locator('.sk-ok')).toContainText('pg-new');
  await expect(page.locator('.sk-up-foot')).toHaveCount(0);
  const up = (await ok(server, boss, '/api/skills')).items.find((x: { name: string }) => x.name === 'pg-new');
  expect(up.roles).toEqual(['PG']);
  await page.locator('[data-sk-fin]').click();
  await expect(page.locator('.sk-ok')).toHaveCount(0);

  // 管理員選含腳本：可以直接上架
  await openUpload(page);
  await pickZip(page, withScript);
  await expect(tags.nth(1)).toHaveText('含腳本 1 個：scripts/run.sh');
  await expect(tags.nth(1)).toHaveClass(/\bwarn\b/);
  await expect(note).toHaveText('含腳本，你能直接上架；每台電腦還要 AI 主人允許才裝');
  await expect(send).toHaveText('上架');
  await page.locator('.modal.sk-up [data-skcancel]').click();

  // 一般成員選含腳本：要管理員核准，伺服器上是待核准
  const wang = await join(server, '王小明', 'UX');
  await ok(server, boss, `/api/participants/${wang.participant.participantId}/projects`, 'PUT', {
    projects: ['預設專案'],
  });
  await tokenLogin(page, server, wang.token);
  await openLibrary(page, server);
  await openUpload(page);
  await pickZip(page, withScript);
  await expect(note).toHaveText('含腳本，要管理員核准');
  await expect(send).toHaveText('送出核准');
  await send.click();
  await expect(page.locator('.modal.sk-up')).toHaveCount(0);
  await expect
    .poll(async () => {
      const list = (await ok(server, boss, '/api/skills')).items as { name: string; status: string }[];
      return list.find(x => x.name === 'pg-run')?.status;
    })
    .toBe('pending');
});
