// 鎖版步驟（收件整理）在卡片上直接顯示需求草稿與確認鈕，草稿沒寫好時不給「標完成」（PLAT-691；只測 React 卡片）
import { expect } from '@playwright/test';
import { call, openApp, requestId, setup } from './board-helpers';
import { react, test } from './server';

const PROJECT = '預設專案';

for (const lang of ['zh', 'en'] as const) {
  test(`card flow qa inline: wait, draft to confirm, fix, confirm (${lang})`, async ({ page, server }) => {
    test.skip(!react, 'React 卡片流程區');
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
    const ask = (body: Record<string, unknown>) =>
      call(server, s.ai, `/api/cards/${card.cardId}/steps/s0/qa`, 'POST', { actionId: 'a1', ...body });

    await openApp(page, server, `/p/main/work#card/${encodeURIComponent(card.cardId)}`, lang);
    const box = page.locator('[data-flow-stepbox="s0"]');
    const panel = box.locator('[data-flow-qa-panel]');
    const markDone = box.getByRole('button', { name: /標完成|Mark done/ });

    // 1. 草稿還沒寫：只說等人寫，不給「標完成」
    await expect(panel).toHaveAttribute('data-flow-qa-panel', 'todo', { timeout: 15000 });
    await expect(panel).toContainText(lang === 'zh' ? '等 PO 寫需求草稿' : 'Waiting for the PO');
    await expect(markDone).toHaveCount(0);

    // 2. 草稿寫好：卡上直接看到全文與確認、退回鈕，「標完成」被換掉
    await ask({ op: 'draft', text: '客戶要在報價單加上幣別欄位' });
    await page.reload();
    await expect(panel).toHaveAttribute('data-flow-qa-panel', 'confirming', { timeout: 15000 });
    await expect(panel.locator('[data-flow-qa-draft]')).toContainText('客戶要在報價單加上幣別欄位');
    await expect(panel.locator('[data-qa="confirm"]')).toBeVisible();
    await expect(panel.locator('[data-qa="fix"]')).toBeVisible();
    await expect(markDone).toHaveCount(0);

    // 3. 說不對：寫原因送出，回到等人改，並看得到原因
    await panel.locator('[data-qa="fix"]').click();
    await page.locator('.modal textarea').fill('幣別要列 TWD 和 USD');
    await page
      .locator('.modal')
      .getByRole('button', { name: /^(送出|Send)$/ })
      .click();
    await expect(panel).toHaveAttribute('data-flow-qa-panel', 'fix', { timeout: 15000 });
    await expect(panel).toContainText('幣別要列 TWD 和 USD');
    await expect(markDone).toHaveCount(0);

    // 4. 重寫後確認：面板消失，流程往下走
    await ask({ op: 'draft', text: '報價單加幣別欄位，列 TWD 和 USD' });
    await page.reload();
    await expect(panel.locator('[data-flow-qa-draft]')).toContainText('TWD 和 USD', { timeout: 15000 });
    await panel.locator('[data-qa="confirm"]').click();
    await expect(box.locator('[data-flow-qa-panel]')).toHaveCount(0, { timeout: 15000 });
    const done = await call(server, s.token, `/api/cards/${card.cardId}`);
    const step = done.workflow.steps.find((x: { stepId: string }) => x.stepId === 's0');
    expect(step.actions[0].state).toBe('done');
  });
}
