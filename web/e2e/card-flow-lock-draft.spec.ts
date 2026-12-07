// PLAT-738：鎖版那一步一律看得到草稿與「確認並鎖版」；草稿在卡片開著時才寫好也要自己更新；「流程等你」同一張卡只列一行（只測 React）
import { expect } from '@playwright/test';
import { call, openApp, requestId } from './board-helpers';
import { react, test } from './server';

for (const lang of ['zh', 'en'] as const) {
  test(`738 鎖版步驟顯示草稿與確認鈕，流程等你只一行 (${lang})`, async ({ page, server }) => {
    test.skip(!react, 'React 卡片流程區');
    test.setTimeout(240000);
    const token = await server.createAdmin();
    const project = await call(server, token, '/api/projects', 'POST', {
      name: '流程專案',
      flowTemplates: ['dev-full'],
    });
    const pid = project.id as string;
    const mk = (roleKey: string, name: string) =>
      call(server, token, '/api/my-ais', 'POST', {
        projects: [pid],
        roleKey,
        role: roleKey,
        name,
        duties: 'x',
        style: 'x',
        autonomy: 'x',
        mustConfirm: 'x',
        handoff: 'x',
      });
    const po = await mk('PO', '產品助手');
    await mk('UX', '設計助手');
    await mk('PG', '程式助手');
    const card = await call(server, po.token, '/api/cards', 'POST', {
      requestId: requestId(),
      project: pid,
      title: '鎖版測試',
      ownerId: po.participantId,
      status: '待處理',
    });
    const id = card.cardId as string;
    await call(server, po.token, `/api/cards/${id}/steps/confirm/report`, 'POST', {
      conditionId: 'c1',
      items: [{ key: 'req', value: '需求' }],
    });

    // 從看板打開卡片，人把「需求確認」標完成
    await openApp(page, server, `/p/${pid}/work`, lang);
    await page.getByText('鎖版測試').first().click();
    const confirmBox = page.locator('[data-flow-stepbox="confirm"]');
    await expect(confirmBox).toBeVisible({ timeout: 15000 });
    await confirmBox.getByRole('button', { name: /標完成|Mark done/ }).click();

    // 卡片開著時 AI 才寫好草稿：不用重新整理，草稿與兩顆鈕自己出現，而且不能有「標完成」
    const lock = page.locator('[data-flow-stepbox="lock"]');
    const panel = lock.locator('[data-flow-qa-panel]');
    await expect(panel).toHaveAttribute('data-flow-qa-panel', 'todo', { timeout: 15000 });
    await call(server, po.token, `/api/cards/${id}/steps/lock/qa`, 'POST', {
      actionId: 'a1',
      op: 'draft',
      text: '客戶要在報價單加上幣別欄位',
    });
    await expect(panel).toHaveAttribute('data-flow-qa-panel', 'confirming', { timeout: 20000 });
    await expect(panel).toContainText('客戶要在報價單加上幣別欄位');
    await expect(lock.getByRole('button', { name: /確認並鎖版|Confirm and lock/ })).toBeVisible();
    await expect(lock.getByRole('button', { name: /退回改|Request changes/ })).toBeVisible();
    await expect(lock.getByRole('button', { name: /標完成|Mark done/ })).toHaveCount(0);

    // 「流程等你」：同一張鎖版卡只一行，寫「等你確認收件整理」，不寫「等你同意」
    await page.goto(`${server.url}/p/${pid}/inbox`);
    const todo = page.locator('[data-flow-todo]');
    await expect(todo).toContainText('鎖版測試', { timeout: 15000 });
    await expect(todo.locator('.sugg-row')).toHaveCount(1);
    await expect(todo).toContainText(/等你確認收件整理|Waiting for you to confirm the intake draft/);
    await expect(todo).not.toContainText(/等你同意|Waiting for your sign-off/);

    // 從卡片確認並鎖版：成功後不再有確認鈕，鎖版步驟完成
    await page.goto(`${server.url}/p/${pid}/work#card/${encodeURIComponent(id)}`);
    await expect(lock.getByRole('button', { name: /確認並鎖版|Confirm and lock/ })).toBeVisible({
      timeout: 15000,
    });
    await lock.getByRole('button', { name: /確認並鎖版|Confirm and lock/ }).click();
    await expect(lock.getByRole('button', { name: /確認並鎖版|Confirm and lock/ })).toHaveCount(0, {
      timeout: 15000,
    });
    const detail = await call(server, token, `/api/cards/${id}`);
    const step = detail.workflow.steps.find((s: { stepId: string }) => s.stepId === 'lock');
    expect(step.actions[0].state).toBe('done');
  });
}
