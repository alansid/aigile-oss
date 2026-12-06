// 原 scripts/message-long-text-ui-test.js：長訊息收合與「展開全文／收合」中英文介面（WEB=react 與 WEB=public 共跑）
import { expect } from '@playwright/test';
import { test } from './server';
import { ok } from './settings-helpers';

test('message-long-text: 長訊息截斷、展開全文與收合（zh / en）', async ({ page, server }) => {
  const human = (await ok(server, null, '/api/join', 'POST', { name: 'Reader', role: 'PO' })) as {
    token: string;
  };
  const texts = [
    Array.from({ length: 7 }, (_, index) => `Line ${index + 1}`).join('\n'),
    'WWWW '.repeat(80) + 'X',
    Array.from({ length: 6 }, (_, index) => `Short ${index + 1}`).join('\n'),
    'Word '.repeat(79) + 'Limit',
  ];
  const ids: string[] = [];
  for (const [index, text] of texts.entries()) {
    const result = await ok(server, human.token, '/api/messages', 'POST', {
      project: '預設專案',
      requestId: `long_text_${index}`,
      text,
    });
    expect(result.messageId).toBeTruthy();
    ids.push(String(result.messageId));
  }

  await page.setViewportSize({ width: 1280, height: 1000 });
  for (const [lang, show, hide] of [
    ['zh', '展開全文', '收合'],
    ['en', 'Show full text', 'Collapse'],
  ] as const) {
    await page.addInitScript(
      ({ token, l }) => {
        localStorage.setItem('aigile-switch-token', token);
        localStorage.setItem('aigile-lang', l);
        localStorage.setItem('aigile-switch-view', 'full');
      },
      { token: human.token, l: lang },
    );
    await page.goto(`${server.url}/p/main/messages`);
    await expect(page.locator(`#msg-${ids[3]!} .msg-text`)).toBeVisible({ timeout: 15000 });

    const inspect = (id: string) =>
      page.evaluate(mid => {
        const article = document.getElementById(`msg-${mid}`);
        const body = article?.querySelector('.msg-text');
        const button = article?.querySelector('button.more');
        return body
          ? {
              clipped: body.scrollHeight > body.clientHeight,
              label: button?.textContent?.trim() || '',
            }
          : null;
      }, id);

    for (const id of ids.slice(2)) {
      expect(await inspect(id)).toEqual({ clipped: false, label: '' });
    }
    for (const id of ids.slice(0, 2)) {
      const btn = page.locator(`#msg-${id} button.more`);
      await expect(btn).toHaveText(show);
      expect((await inspect(id))?.clipped).toBe(true);
      await btn.click();
      await expect(btn).toHaveText(hide);
      expect((await inspect(id))?.clipped).toBe(false);
      await btn.click();
      await expect(btn).toHaveText(show);
      expect((await inspect(id))?.clipped).toBe(true);
    }
  }
});
