// 在訊息頁底下的「回覆」框打「同意照辦」：算進卡片流程了沒，留在那則訊息上（舊版與新版共跑，PLAT-592）
import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { test } from './server';

const PROJECT = '預設專案';

test('回覆框打同意照辦：算了、沒算都在那則訊息上說清楚', async ({ page, server }) => {
  test.slow();
  const s = await setup(server);
  const P = encodeURIComponent(PROJECT);
  const base = {
    skipWhen: 'never',
    approval: { required: false, count: 1, allowAuthor: true, eligibleIds: [] },
    scope: 'card',
    completion: 'manual',
    when: 'always',
    version: 2,
    assignee: { kind: 'person', id: s.aiId },
  };
  const step = (id: string, action: string, dependsOn: string[], pass: unknown[] = []) => ({
    ...base,
    id,
    name: id,
    action,
    dependsOn,
    conditions: { before: [], pass },
  });
  const wf = await call(server, s.token, `/api/projects/${P}/workflow`);
  await call(server, s.token, `/api/projects/${P}/workflow`, 'PUT', {
    mode: 'configured',
    baseRevision: wf.revision,
    repositories: [],
    flows: [
      {
        id: 'main',
        name: '交付',
        cardTypes: [],
        isDefault: true,
        emergency: false,
        steps: [
          step('dev', 'develop', []),
          step(
            'qa',
            'custom',
            ['dev'],
            [
              {
                id: 'ok',
                type: 'approve',
                who: [{ kind: 'person', id: s.meId }],
                back: { to: 'dev', max: 3 },
              },
            ],
          ),
        ],
      },
    ],
  });
  await call(server, s.token, `/api/projects/${P}/flow-v2`, 'PUT', { on: true });

  const mk = async (title: string) =>
    (
      await call(server, s.ai, '/api/cards', 'POST', {
        project: PROJECT,
        title,
        requestId: requestId(),
        ownerId: s.aiId,
        status: '進行中',
      })
    ).cardId as string;
  const ask = async (cardId: string, text: string) =>
    call(server, s.ai, '/api/messages', 'POST', {
      project: PROJECT,
      text,
      cardId,
      recipientIds: [s.meId],
      replyFrom: [s.meId],
      requestId: requestId(),
    });

  // 開發做完了：輪到我點頭
  const ready = await mk('輪到點頭的卡');
  await call(server, s.ai, `/api/cards/${ready}/steps`, 'POST', { stepId: 'dev', status: 'done' });
  const askReady = await ask(ready, `[需確認] ${ready} 做好了，請你看過後同意`);
  // 開發還沒做完：還沒輪到
  const early = await mk('還沒輪到的卡');
  const askEarly = await ask(early, `[需確認] ${early} 請你看過後同意`);

  await openApp(page, server, '/p/main/messages');
  for (const [msg, expected] of [
    [askReady, '已算進流程'],
    [askEarly, '沒算進流程'],
  ] as const) {
    const row = page.locator(`#msg-${msg.messageId}`);
    await expect(row).toBeVisible();
    await row.hover();
    await row
      .getByRole('button', { name: /^回覆$|^Reply$/ })
      .or(row.locator('[data-reply]'))
      .first()
      .click();
    await page.locator('.composer textarea').fill('同意照辦');
    await page
      .locator('.composer')
      .getByRole('button', { name: /送出|Send/ })
      .click();
    await expect(row.locator('.flow-note')).toContainText(expected, { timeout: 10000 });
  }
  // 沒算的那則有連結，指到卡片那一步
  await expect(page.locator(`#msg-${askEarly.messageId} .flow-note :is(a, button)`)).toBeVisible();
});
