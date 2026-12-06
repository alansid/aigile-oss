// 送需求草稿後的通知：寫卡號、標題、一句摘要，「打開」能直接開那張卡的確認畫面（訊息頁、收件匣；舊版與新版共跑，PLAT-699）
import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { test } from './server';

const PROJECT = '預設專案';

for (const lang of ['zh', 'en'] as const) {
  test(`flow qa notice: card info and a link that opens the confirm page (${lang})`, async ({
    page,
    server,
  }) => {
    const s = await setup(server);
    const P = encodeURIComponent(PROJECT);
    const base = {
      scope: 'card',
      completion: 'manual',
      dependsOn: [],
      skipWhen: 'never',
      when: 'always',
      conditions: { before: [], pass: [] },
      approval: { required: false, count: 1, allowAuthor: false, eligibleIds: [] },
      version: 2,
      action: 'custom',
    };
    await call(server, s.token, `/api/projects/${P}/flow-v2`, 'PUT', { on: true });
    const wf = await call(server, s.token, `/api/projects/${P}/workflow`);
    await call(server, s.token, `/api/projects/${P}/workflow`, 'PUT', {
      mode: 'configured',
      baseRevision: wf.revision,
      repositories: [],
      flows: [
        {
          id: 'f1',
          name: 'f1',
          cardTypes: [],
          isDefault: true,
          emergency: false,
          steps: [
            {
              ...base,
              id: 's0',
              name: '收件',
              assignee: { kind: 'person', id: s.aiId },
              actions: [
                {
                  id: 'a1',
                  type: 'intake',
                  who: [{ kind: 'person', id: s.aiId }],
                  confirm: [{ kind: 'person', id: s.meId }],
                  mode: 'any',
                },
              ],
            },
          ],
        },
      ],
    });
    const card = await call(server, s.ai, '/api/cards', 'POST', {
      requestId: requestId(),
      project: PROJECT,
      title: '報價單加幣別',
      ownerId: s.aiId,
      status: '待處理',
    });
    await call(server, s.ai, `/api/cards/${card.cardId}/steps/s0/qa`, 'POST', {
      actionId: 'a1',
      op: 'draft',
      text: '客戶要在報價單加上幣別欄位',
    });

    // 訊息頁：通知裡有卡號與摘要，點「打開」開確認畫面
    await openApp(page, server, '/p/main/messages', lang);
    const note = page
      .locator('[data-testid="msg-item"], .msg')
      .filter({ hasText: '客戶要在報價單加上幣別欄位' })
      .first();
    // 卡號在訊息本文裡（畫面上同一張卡的訊息會把卡號收在分組標題，不重複顯示）
    const items = (await call(server, s.token, '/api/messages?limit=20')).items as { text: string }[];
    expect(items.find(m => m.text.includes('客戶要在報價單加上幣別欄位'))?.text).toMatch(
      new RegExp(String.raw`^\[通知\] ${card.cardId}「報價單加幣別」收件整理好了.*請開：/ask/q_\d+$`),
    );
    await expect(note).toContainText('報價單加幣別');
    await note.locator('a[data-flow-qa]').click();
    await expect(page.locator('.modal').filter({ hasText: '客戶要在報價單加上幣別欄位' })).toBeVisible();
  });
}
