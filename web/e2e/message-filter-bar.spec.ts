// 訊息頁篩選窄列：三個下拉並排不撐滿、精簡／完整與 AI 現況同行、收起與清除篩選、頂欄單一搜尋框
import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { react, test } from './server';

const PROJECT = '預設專案';

test('訊息頁篩選列為單排窄列，三個下拉並排、有篩選時亮起並可清除收起', async ({ page, server }) => {
  test.skip(!react, 'React 訊息頁篩選窄列驗證');
  const s = await setup(server);
  await call(server, s.ai, '/api/messages', 'POST', {
    requestId: requestId(),
    project: PROJECT,
    text: '[進度] 窄列排版驗證訊息',
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page, server, '/p/main/messages');

  // 頂端只留一個搜尋框
  await expect(page.locator('input[type="search"]:visible')).toHaveCount(1);

  const filterBtn = page.locator('.tb-filter-btn:visible').first();
  await filterBtn.click();

  const drawer = page.locator('#msg-flt-drawer');
  await expect(drawer).toBeVisible();

  const layout = await drawer.evaluate(el => {
    const bar = el.getBoundingClientRect();
    const controls = [...el.querySelectorAll('.ui-sel-btn, .flt-seg, .flt-chk, .flt-hide-btn')].map(node =>
      node.getBoundingClientRect(),
    );
    const minTop = Math.min(...controls.map(r => r.top));
    const maxBottom = Math.max(...controls.map(r => r.bottom));
    return {
      barHeight: bar.height,
      barWidth: bar.width,
      controlWidths: controls.map(r => r.width),
      rowSpan: maxBottom - minTop,
    };
  });
  expect(layout.barHeight).toBeLessThanOrEqual(56);
  expect(layout.rowSpan).toBeLessThanOrEqual(40);
  for (const w of layout.controlWidths) expect(w).toBeLessThan(layout.barWidth * 0.4);

  // 選取成員與類型後，按鈕顯示數字、下拉亮起，並出現清除篩選
  await page.getByTestId('message-member-filter').click();
  await page.locator('.ui-sel-menu .ui-sel-opt').filter({ hasText: '程式助手' }).click();
  await drawer.getByRole('button', { name: /類型/ }).click();
  await page.locator('.ui-sel-menu .ui-sel-opt').filter({ hasText: '進度' }).click();

  await expect(filterBtn).toHaveClass(/\bactive\b/);
  await expect(filterBtn.locator('.tb-flt-badge')).toHaveText('2');
  await expect(drawer.locator('.msg-flt-sel.on')).toHaveCount(2);

  const clearBtn = drawer.locator('[data-flt-clear]');
  await expect(clearBtn).toBeVisible();
  await clearBtn.click();
  await expect(filterBtn.locator('.tb-flt-badge')).toHaveCount(0);
  await expect(drawer.locator('.msg-flt-sel.on')).toHaveCount(0);
  await expect(clearBtn).toHaveCount(0);

  // 最右「收起」可關閉篩選列
  await drawer.locator('[data-flt-hide]').click();
  await expect(drawer).toBeHidden();
});

test('訊息頁篩選列在深色英文與 375px 手機版不跑版、不橫向溢位', async ({ page, server }) => {
  test.skip(!react, 'React 訊息頁篩選窄列深色英文與手機驗證');
  await setup(server);

  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page, server, '/p/main/messages', 'en');
  await page.locator('.tb-filter-btn:visible').first().click();

  const drawer = page.locator('#msg-flt-drawer');
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('button', { name: /Member/ })).toBeVisible();
  await expect(drawer.getByRole('button', { name: /Type/ })).toBeVisible();
  await expect(drawer.getByRole('button', { name: /Time/ })).toBeVisible();
  await expect(drawer.getByText('AI status')).toBeVisible();
  await expect(drawer.locator('[data-flt-hide]')).toHaveText(/Hide/);

  const barBox = await drawer.boundingBox();
  expect(barBox?.height ?? 999).toBeLessThanOrEqual(56);

  await page.setViewportSize({ width: 375, height: 800 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});
