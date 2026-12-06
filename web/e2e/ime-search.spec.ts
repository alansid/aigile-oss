// 舊 scripts/ime-search-ui-test.js：搜尋框用注音打字，還在選字時不重畫、不篩；選完字才篩；英文每打一個字就篩
import { expect, type CDPSession, type Page } from '@playwright/test';
import { test } from './server';
import { ok, tokenLogin } from './settings-helpers';

const CARDS = '.crow:not(.arch), .ctile';

// 組字「ㄓ」→「ㄓㄨㄥ」期間框不能被換掉、清單不變；選「中」後才篩；回傳篩完的筆數
async function ime(page: Page, cdp: CDPSession, sel: string, rows: string) {
  const box = page.locator(sel);
  await expect(box).toBeVisible();
  await expect(page.locator(rows).first()).toBeVisible();
  const total = await page.locator(rows).count();
  await box.fill('');
  await box.focus();
  await box.evaluate(el => el.setAttribute('data-keep', '1'));
  for (const text of ['ㄓ', 'ㄓㄨ', 'ㄓㄨㄥ']) {
    await cdp.send('Input.imeSetComposition', {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
    await expect(box).toHaveValue(text);
    await expect(box).toHaveAttribute('data-keep', '1');
    await expect(box).toBeFocused();
    expect(await page.locator(rows).count(), '組字中清單不變').toBe(total);
  }
  await cdp.send('Input.insertText', { text: '中' });
  await expect.poll(() => page.locator(rows).count()).toBeLessThan(total);
  await expect(box).toHaveValue('中');
  return page.locator(rows).count();
}

test('ime-search-ui: 注音組字中不篩、選完字才篩（看板、成員與權限、我的 AI）', async ({ page, server }) => {
  test.slow();
  await page.setViewportSize({ width: 1400, height: 800 });
  const boss = await server.createAdmin();
  const ids: string[] = [];
  for (const [name, role] of [
    ['王中明', 'UX'],
    ['Alice', 'QA'],
  ])
    ids.push((await ok(server, null, '/api/join', 'POST', { name, role })).participant.participantId);
  await ok(server, boss, '/api/members/matrix', 'PUT', {
    changes: ids.map(id => ({ id, projects: ['預設專案'] })),
  });
  for (const [i, title] of ['中文搜尋卡', 'apple 卡', '第三張'].entries())
    await ok(server, boss, '/api/cards', 'POST', { requestId: `c${i}`, project: '預設專案', title });
  const cdp = await page.context().newCDPSession(page);
  const cards = page.locator(CARDS);
  const q = page.locator('#card-q');

  // 1. 工作頁搜尋卡片（1400 與 1280 都展開篩選列）
  await tokenLogin(page, server, boss, '/p/main/work');
  await page.locator('[data-tb-filter]').click();
  await expect(q).toBeVisible();
  for (const width of [1400, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(page.locator('[data-tb-filter]')).toBeVisible();
    await expect(page.locator('#work-flt-drawer')).toBeVisible();
    expect(await ime(page, cdp, '#card-q', CARDS), `${width} 只剩「中文搜尋卡」`).toBe(1);
    // 英文沒有組字：每打一個字就篩
    await q.fill('');
    await expect(cards).toHaveCount(3);
    await q.focus();
    await cdp.send('Input.insertText', { text: 'e' });
    await expect(cards).toHaveCount(1);
    await expect(q).toHaveValue('e');
    await q.fill('');
    await expect(cards).toHaveCount(3);
  }
  await q.focus();
  await cdp.send('Input.insertText', { text: 'e' });
  await expect(cards).toHaveCount(1);
  await page.locator('#work-flt-drawer [data-flt-clear]').click();
  await expect(cards).toHaveCount(3);
  await page.setViewportSize({ width: 1400, height: 700 });

  // 2. 成員與權限：左邊搜尋成員、右邊共用篩選列
  await page.goto(`${server.url}/members`);
  await page.locator('[data-pm-view="byMember"]').click();
  await ime(page, cdp, '#pm-mq', '[data-pm-mem]');
  await page.locator('[data-pm-view="byProject"]').click();
  await page.locator('[data-pm-proj="預設專案"]').click();
  await ime(page, cdp, '#fb-q-perm', '.pm-table .c-name');

  // 3. 我的 AI 搜尋框（8 個 AI 才出現篩選列）
  for (const name of ['中文助手', '測試一', '測試二', 'PG甲', 'PG乙', 'QA丙', 'UX丁', 'BA戊'])
    await ok(server, boss, '/api/my-ais', 'POST', {
      projects: ['預設專案'],
      roleKey: 'PG',
      role: 'PG',
      name,
      duties: 'x',
      style: 'x',
      autonomy: 'x',
      mustConfirm: 'x',
      handoff: 'x',
    });
  await page.goto(`${server.url}/my-ai`);
  const rows = page.locator('.ma-row');
  const mine = page.locator('#fb-q-myai');
  expect(await ime(page, cdp, '#fb-q-myai', '.ma-row'), '我的 AI 只剩「中文助手」').toBe(1);
  await expect(mine).toHaveAttribute('data-keep', '1');

  // Windows 有的輸入法組字中送的 input 沒標 isComposing（修正前就是這樣被篩成 0 筆、留下注音）
  await mine.fill('');
  await expect(rows).toHaveCount(8);
  await mine.focus();
  await mine.dispatchEvent('compositionstart', { data: '' });
  const quirk = (text: string) =>
    mine.evaluate((el: HTMLInputElement, value) => {
      // 走原生 setter，React 的受控框才認得這次變更
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
      el.dispatchEvent(
        new InputEvent('input', { bubbles: true, inputType: 'insertCompositionText', isComposing: false }),
      );
    }, text);
  for (const text of ['ㄘ', 'ㄘㄜ', 'ㄘㄜˋ', '測ㄕ', '測ㄕˋ']) await quirk(text);
  await expect(mine).toHaveValue('測ㄕˋ');
  await expect(rows, '沒標 isComposing 的組字 input 也不篩').toHaveCount(8);
  await expect(mine).toHaveAttribute('data-keep', '1');
  await mine.evaluate((el: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, '測試');
    el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '測試' }));
  });
  await expect(rows, '選完字才篩（測試一、測試二）').toHaveCount(2);
  await expect(mine).toHaveValue('測試');
  // 「清除篩選」要清掉框裡的字
  await mine.fill('zzz');
  await page.locator('.fb-clear').click();
  await expect(rows).toHaveCount(8);
  await expect(mine).toHaveValue('');
});
