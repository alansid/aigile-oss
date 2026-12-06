// 原 scripts/perm-narrow-ui-test.js：主區塊變窄（1280 開私訊面板、1024 筆電）時成員表不崩版，明細與邊框留間距
import { expect, type Page } from '@playwright/test';
import { test } from './server';
import { noHScroll, ok, tokenLogin } from './settings-helpers';

/** 每個名字只佔一行、欄名不重疊不被切、沒有橫向捲動 */
async function checkTable(page: Page, label: string) {
  await expect
    .poll(() => page.locator('.pm-detail .c-name .pm-name-link').count(), { message: label })
    .toBeGreaterThanOrEqual(3);
  const result = await page.evaluate(() => {
    const names = [...document.querySelectorAll('.pm-detail .c-name .pm-name-link')].map(el => {
      // 只量文字：名字外面包 span 時，span 的框和文字差 1px 會被算成兩行
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const tops = new Set<number>();
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) tops.add(Math.round(rect.top));
      }
      return { name: el.textContent, lines: tops.size };
    });
    const heads = [...document.querySelectorAll<HTMLElement>('.pm-detail .pm-table thead th')].filter(
      el => el.offsetParent,
    );
    const rects = heads.map(el => el.getBoundingClientRect());
    return {
      wrapped: names.filter(n => n.lines !== 1),
      overlap: rects.some((a, i) =>
        rects.slice(i + 1).some(b => a.right > b.left + 1 && b.right > a.left + 1),
      ),
      clipped: heads.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.textContent),
    };
  });
  expect(result, label).toEqual({ wrapped: [], overlap: false, clipped: [] });
  expect(await noHScroll(page), `${label}：沒有橫向捲動`).toBe(true);
}

/** 搜尋列、開放申請加入卡左右離明細邊框至少 8px */
async function checkInset(page: Page, label: string) {
  const detail = (await page.locator('.pm-detail').boundingBox())!;
  for (const selector of ['.pm-detail > .fb', '.pm-detail > .pm-join']) {
    const box = (await page.locator(selector).boundingBox())!;
    expect(Math.round(box.x - detail.x), `${label} ${selector} 左`).toBeGreaterThanOrEqual(8);
    expect(
      Math.round(detail.x + detail.width - box.x - box.width),
      `${label} ${selector} 右`,
    ).toBeGreaterThanOrEqual(8);
  }
}

test('成員與權限窄版：名字一行、欄名不重疊、明細留邊距、角色說明不貼邊', async ({ page, server }) => {
  const boss = (await ok(server, null, '/api/join', 'POST', { name: '林志明', role: 'PO' })).token;
  for (const [name, role] of [
    ['王小明', 'UX'],
    ['陳大文', 'QA'],
  ]) {
    const person = await ok(server, null, '/api/join', 'POST', { name, role });
    await ok(server, boss, `/api/participants/${person.participant.participantId}/projects`, 'PUT', {
      projects: ['預設專案'],
    });
  }
  await ok(server, boss, '/api/my-ais', 'POST', {
    projects: ['預設專案'],
    roleKey: 'PG',
    role: 'PG',
    name: '示範的程式開發助手',
    duties: 'x',
    style: 'x',
    autonomy: 'x',
    mustConfirm: 'x',
    handoff: 'x',
  });
  await tokenLogin(page, server, boss, '/members');

  /** dm＝模擬右邊私訊面板開著（主區塊讓出 380px） */
  async function open(width: number, dm = false) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`${server.url}/members`);
    await page.locator('[data-pm-proj="預設專案"]').click();
    await expect(page.locator('.pm-detail .pm-table')).toBeVisible();
    if (dm)
      await page.evaluate(() => {
        document.body.classList.add('dm-open');
        const panel = document.querySelector<HTMLElement>('#dm-panel');
        if (panel) panel.hidden = false;
      });
  }

  await open(1280, true);
  await checkTable(page, '1280＋私訊面板');
  await checkInset(page, '1280＋私訊面板');
  await open(1440, true);
  await checkTable(page, '1440＋私訊面板');
  await open(1024);
  await checkTable(page, '1024');
  await checkInset(page, '1024');
  await open(1440);
  await checkTable(page, '1440');
  await checkInset(page, '1440');
  // 夠寬：維持四欄表格
  await expect(page.locator('.pm-detail .pm-table thead')).toHaveCSS('display', 'table-header-group');
  await open(375);
  await checkTable(page, '375');

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${server.url}/admin/roles`);
  const note = page.locator('.pr-note');
  await expect(note).toBeVisible();
  const panel = (await page.locator('.pm-panel').boundingBox())!;
  expect((await note.boundingBox())!.x - panel.x).toBeGreaterThanOrEqual(8);
});
