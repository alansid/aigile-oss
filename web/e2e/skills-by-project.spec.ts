// 原 scripts/skills-by-project-ui-test.js：技能依專案分（同步清單分段、技能庫預設篩所在專案、多專案提醒、共用區提醒、按專案分組）
import { expect, type Page } from '@playwright/test';
import { aiToken, join, makeAi, openAiSkills, clickLibraryEntry, publish } from './skill-helpers';
import { test, type Server } from './server';
import { ok, request, tokenLogin } from './settings-helpers';

const MAIN = '預設專案';

async function seed(server: Server) {
  const boss = (await join(server, '林小安')).token;
  const sitc: string = (await ok(server, boss, '/api/projects', 'POST', { name: '投信', code: 'sitc' })).id;
  const platPg = await makeAi(server, boss, '平台PG', 'PG', [MAIN]);
  const sitcPg = await makeAi(server, boss, '投信PG', 'PG', [sitc]);
  const both = await makeAi(server, boss, '兩邊PG', 'PG', [MAIN, sitc]);
  await publish(server, boss, MAIN, 'plat-rules');
  // 名稱跟投信的交錯：照名稱排是 plat-rules、sitc-all、sitc-pg、zz-plat
  await publish(server, boss, MAIN, 'zz-plat');
  await publish(server, boss, sitc, 'sitc-all');
  await publish(server, boss, sitc, 'sitc-pg', { roles: ['PG'] });
  return { boss, sitc, platPg, sitcPg, both };
}

const syncOf = async (server: Server, boss: string) => (await ok(server, boss, '/api/skill-sync')).items;
const byId = (list: { aiId: string }[], id: string) => list.find(a => a.aiId === id) as any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** 同步工具回報裝好了；平台PG 另外回報同資料夾有別的專案的技能 */
async function report(server: Server, aiId: string, count: number, sharedOthers?: unknown[]) {
  const token = aiToken(server, aiId);
  const mine = (await ok(server, token, '/api/me/skills')).items.map((s: { skillId: string }) => s.skillId);
  await ok(server, token, '/api/me/skills/installed', 'POST', {
    skillIds: mine.slice(0, count),
    ...(sharedOthers && { sharedOthers }),
  });
  return token;
}

const warnText = '同資料夾有別的專案的技能（sitc-all）';

/** 每個專案標題底下各列了哪些技能 */
const groups = (box: ReturnType<Page['locator']>) =>
  box.evaluate(el =>
    [...el.querySelectorAll('.sk-ai-pj')].map(h => {
      const out = [h.firstChild!.textContent!.trim()];
      for (let n = h.nextElementSibling; n && !n.matches('.sk-ai-pj'); n = n.nextElementSibling)
        if (n.matches('.sk-row')) out.push(n.querySelector('.sk-main b')!.textContent!);
      return out;
    }),
  );

test('技能依專案分：API、我的 AI 分組、多專案與共用區提醒', async ({ page, server }) => {
  test.setTimeout(120_000);
  const s = await seed(server);
  const ids = (list: { name: string }[]) => list.map(x => x.name);

  // API：同步清單帶 AI 所屬專案；技能庫帶 AI 在幾個專案（只給數字）
  let sync = await syncOf(server, s.boss);
  expect(byId(sync, s.both).projects.sort()).toEqual([MAIN, s.sitc].sort());
  expect(ids(byId(sync, s.platPg).skills)).toEqual(['plat-rules', 'zz-plat']);
  expect(Array.isArray(byId(sync, s.platPg).removedItems)).toBe(true);
  const library = await ok(server, s.boss, '/api/skills');
  const aiIn = (pj: string, id: string) =>
    library.projects
      .find((p: { id: string }) => p.id === pj)
      .ais.find((a: { participantId: string }) => a.participantId === id);
  expect([aiIn(MAIN, s.both).projectCount, aiIn(MAIN, s.platPg).projectCount]).toEqual([2, 1]);

  // 名稱不合規則的丟掉；舊工具不帶 sharedOthers 就沒有提醒
  await report(server, s.platPg, 9, ['sitc-all', 'Bad Name', 5, '../x']);
  await report(server, s.both, 1);
  sync = await syncOf(server, s.boss);
  expect(byId(sync, s.platPg).sync.warn).toBe(`${warnText}，別的 AI 也會讀到，建議分開資料夾`);
  expect(byId(sync, s.platPg).sync.lastLine).toBe('');
  expect(byId(sync, s.both).sync.warn).toBe('');

  await tokenLogin(page, server, s.boss);
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 900 });
    // 我的 AI › 技能：寫在幾個專案、按專案分組（名稱交錯也分得開）、共用區提醒
    await page.goto(`${server.url}/my-ai`);
    const both = await openAiSkills(page, s.both);
    await expect(both.locator('.sk-multi-ai')).toContainText(
      '這隻 AI 在 2 個專案（預設專案、投信），會拿到每個專案的技能',
    );
    await expect(both.locator('.sk-ai-pj')).toHaveCount(2);
    expect(await groups(both)).toEqual([
      [MAIN, 'plat-rules', 'zz-plat'],
      ['投信', 'sitc-all', 'sitc-pg'],
    ]);
    await expect(both.locator('.sk-ai-pj').nth(1)).toHaveText(/^投信\s*2 個技能$/);
    await page.goto(`${server.url}/my-ai`);
    const plat = await openAiSkills(page, s.platPg);
    await expect(plat).toContainText(warnText);
    await expect(plat.locator('.sk-multi-ai')).toHaveCount(0);
    await expect(plat.locator('.sk-ai-pj')).toHaveCount(0);
  }

  // 英文介面
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => localStorage.setItem('aigile-lang', 'en'));
  await page.goto(`${server.url}/my-ai`);
  const both = await openAiSkills(page, s.both);
  await expect(both.locator('.sk-multi-ai')).toContainText(
    /This AI is in 2 projects \(.+\) and gets (the skills of each one|every project's skills)/,
  );
  await expect(both.locator('.sk-ai-pj span').nth(1)).toHaveText('2 skills');
});

test('技能庫：預設篩到所在的專案、多專案提醒', async ({ page, server }) => {
  const s = await seed(server);
  await tokenLogin(page, server, s.boss);
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 900 });
    // 從投信進來：技能庫預設篩投信
    const visited = page.waitForResponse(r => r.url().includes('/visit') && r.ok(), { timeout: 3000 });
    await page.goto(`${server.url}/p/${encodeURIComponent(s.sitc)}/my-ai`);
    await visited.catch(() => {}); // 10 分鐘內進過就不再記
    await expect(page.locator('#myai-pane, #myai-body, .ma-list').first()).toBeVisible();
    await clickLibraryEntry(page);
    const chip = (v: string) => page.locator(`.sk-chip[data-skf="${v}"]`);
    await expect(chip(s.sitc)).toHaveAttribute('aria-pressed', 'true');
    const names = page.locator('.sk-card .sk-nm');
    await expect.poll(async () => (await names.allTextContents()).sort()).toEqual(['sitc-all', 'sitc-pg']);
    await expect(page.locator('.sk-multi')).toContainText('兩邊PG 在 2 個專案，會拿到每個專案的技能');
    await expect(page.locator('.sk-multi')).not.toContainText('平台PG');
    await chip('').click();
    await expect(page.locator('.sk-card')).toHaveCount(4);
  }
});

test('技能同步清單：只列所在專案、看全部分段、各段同步、同步中不重複叫', async ({ page, server }) => {
  test.setTimeout(120_000);
  const s = await seed(server);
  await report(server, s.platPg, 9, ['sitc-all']);
  await report(server, s.both, 1);
  await tokenLogin(page, server, s.boss);
  const modal = page.locator('.modal').filter({ has: page.locator('.sy-pj') });
  const secs = () => modal.locator('.sy-pj').evaluateAll(l => l.map(x => (x as HTMLElement).dataset.syPj));
  const section = (pj: string) => modal.locator(`.sy-pj[data-sy-pj="${pj}"]`);
  const row = (pj: string, id: string) => section(pj).locator(`.sy-row[data-sy="${id}"]`);
  const overflow = () => modal.evaluate(m => m.scrollWidth - m.clientWidth);
  const open = async () => {
    await page.goto(`${server.url}/p/main/my-ai?sync=1`);
    await expect(modal).toBeVisible();
  };

  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 900 });
    // 從平台進來：只列平台那一段，不出現投信的 AI 和技能
    await open();
    expect(await secs()).toEqual([MAIN]);
    await expect(modal).not.toContainText(/投信PG|sitc-pg/);
    await expect(row(MAIN, s.both)).toContainText('plat-rules');
    await expect(modal.locator('[data-sy-all]')).toHaveText('同步這個專案（2 隻）');
    await expect(row(MAIN, s.platPg).locator('[data-sy-warn]')).toContainText(warnText);
    expect(await overflow()).toBeLessThanOrEqual(1);
    await expect(page.locator('#ma-sync [data-sy-banner]')).toHaveText('同步這個專案');
    // 看全部專案：分段、各段自己的按鈕、全部同步寫明幾個專案幾隻
    await modal.locator('[data-sy-unscope]').click();
    await expect.poll(secs).toEqual([MAIN, s.sitc]);
    await expect(section(s.sitc).locator('.sy-pj-h')).toHaveText(/^投信\s*2 隻 AI\s*同步這個專案（2 隻）$/);
    await expect(row(s.sitc, s.both)).not.toContainText('plat-rules');
    await expect(modal.locator('[data-sy-all]')).toHaveText('全部同步（2 個專案、3 隻 AI）');
    // 兩邊PG 上次只裝了 plat-rules：投信那段寫有新版，不寫已裝好
    await expect(row(s.sitc, s.both).locator('.sy-st')).toHaveText('● 有新版');
    expect(await overflow()).toBeLessThanOrEqual(1);
  }

  // 同步投信這段：只叫醒投信的兩隻
  await modal.locator(`[data-sy-pjgo="${s.sitc}"]`).click();
  await expect
    .poll(async () => {
      const now = await syncOf(server, s.boss);
      return [s.sitcPg, s.both, s.platPg].map(id => !!byId(now, id).sync.requestedAt);
    })
    .toEqual([true, true, false]);
  // 叫醒指令帶 --project
  const db = new (await import('node:sqlite')).DatabaseSync(`${server.dataDir}/switch.db`);
  const dm = db
    .prepare("SELECT text FROM dms WHERE ai_id = ? AND text LIKE '[技能同步]%' ORDER BY created_at DESC")
    .get(s.both) as { text: string };
  db.close();
  expect(dm.text).toContain(`--skills-only --project "${s.sitc}"`);
  expect(byId(await syncOf(server, s.boss), s.both).sync.scope).toBe(s.sitc);
  await ok(server, aiToken(server, s.both), '/api/me/skills/sync-status', 'POST', {
    state: 'running',
    project: s.sitc,
  });
  await open();
  await expect(row(MAIN, s.both).locator('[data-sy-busy]')).toHaveText(
    '正在同步「投信」的技能，好了再同步這一段',
  );
  await expect(modal.locator('[data-sy-all]')).toHaveText('同步這個專案（1 隻）');
  const busy = await request(server, s.boss, '/api/skill-sync', 'POST', {
    aiIds: [s.both],
    project: MAIN,
  });
  expect([busy.status, busy.body.error.code]).toEqual([409, 'SYNC_BUSY']);
  await expect(row(MAIN, s.both).locator('.sy-st')).toHaveText(/^(● 有新版|⚠ 要處理)$/);

  // 英文介面
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => localStorage.setItem('aigile-lang', 'en'));
  await open();
  await expect(modal.locator('[data-sy-unscope]')).toHaveText('Show all projects ›');
  await expect(row(MAIN, s.platPg).locator('[data-sy-warn]')).toContainText(
    'This folder has skills from another project (sitc-all); other AIs here will load them too',
  );
});
