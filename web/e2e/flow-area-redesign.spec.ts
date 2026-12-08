// PLAT-695 第 2 點：流程區只畫走過的路、沒走的收起來；現在這一步標明輪到誰、狀態用中文（只跑 React）
import { expect } from '@playwright/test';
import { react, test } from './server';
import { ok, tokenLogin } from './settings-helpers';

test('plat695: 流程區收起沒走的路線、輪到你與輪到別人分開', async ({ page, server }, testInfo) => {
  test.skip(!react, '新流程區只在 React 畫面');
  test.slow();
  const join = async (name: string, role: string) => {
    const j = (await ok(server, null, '/api/join', 'POST', { name, role })) as {
      token: string;
      participant: { participantId: string };
    };
    return { id: j.participant.participantId, token: j.token };
  };
  const lead = await join('Lead', 'PO');
  const dev = await join('Dev', 'PG');
  const project = (
    (await ok(server, lead.token, '/api/projects')) as { items: Array<{ id: string; slug?: string }> }
  ).items[0]!;
  await ok(server, lead.token, `/api/participants/${dev.id}/projects`, 'PUT', { projects: [project.id] });
  const P = encodeURIComponent(project.id);
  const wf = `/api/projects/${P}/workflow`;
  await ok(server, lead.token, `/api/projects/${P}/flow-v2`, 'PUT', { on: true });
  const base = {
    scope: 'card',
    version: 2,
    skipWhen: 'never',
    assignee: { kind: 'person', id: dev.id },
    approval: { required: false, count: 1, allowAuthor: true, eligibleIds: [] },
    conditions: { before: [], pass: [] },
  };
  const steps = [
    {
      ...base,
      id: 'pick',
      assignee: { kind: 'person', id: lead.id },
      name: '快速還是完整？',
      action: 'custom',
      kind: 'decision',
      dependsOn: [],
      decision: {
        who: [{ kind: 'person', id: lead.id }],
        options: [
          { id: 'o1', label: '快速', end: false },
          { id: 'o2', label: '完整', end: false },
        ],
      },
    },
    {
      ...base,
      id: 'quick',
      name: '開發（快速）',
      action: 'custom',
      dependsOn: ['pick'],
      via: { pick: ['o1'] },
    },
    {
      ...base,
      id: 'full',
      name: '開發（完整）',
      action: 'custom',
      dependsOn: ['pick'],
      via: { pick: ['o2'] },
    },
    { ...base, id: 'check', name: '收尾', action: 'custom', dependsOn: ['quick', 'full'] },
  ];
  await ok(server, lead.token, wf, 'PUT', {
    mode: 'configured',
    baseRevision: ((await ok(server, lead.token, wf)) as { revision: number }).revision,
    repositories: [],
    flows: [{ id: 'main', name: 'main', isDefault: true, cardTypes: [], emergency: false, steps }],
  });
  const cardId = (
    (await ok(server, lead.token, '/api/cards', 'POST', {
      project: project.id,
      title: 'route-card',
      type: '工作',
      requestId: 'route-card',
      ownerId: dev.id,
      status: '進行中',
    })) as { cardId: string }
  ).cardId;
  const slug = encodeURIComponent(project.slug || project.id);
  await page.setViewportSize({ width: 1280, height: 850 });

  // 決策點輪到我：琥珀底、等你選
  await tokenLogin(page, server, lead.token, `/p/${slug}/work#card/${cardId}`);
  const box = page.locator('[data-flow-stepbox]').first();
  await expect(box).toHaveAttribute('data-turn', 'me', { timeout: 10000 });
  await expect(box.locator('[data-flow-badge]')).toHaveText('等你選');
  await expect(page.locator('[data-flow-notrun]')).toHaveCount(0);

  // 選「快速」後：另一條分支收成「沒走的路線 1 步」，點開才看得到
  await box.getByRole('button', { name: '快速', exact: true }).click();
  const devStep = page.locator('[data-flow-stepbox="quick"]');
  await expect(devStep).toHaveAttribute('data-turn', 'other');
  await expect(devStep.locator('[data-flow-badge]')).toContainText('等人處理');
  await expect(devStep).toContainText('輪到：');
  await expect(devStep).toContainText('Dev');
  await expect(devStep).toContainText('你也可以代為處理');
  await expect(devStep.getByRole('button', { name: '標完成' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('plat743-after.png') });
  const toggle = page.locator('[data-flow-notrun]');
  await expect(toggle).toContainText('沒走的路線 1 步', { timeout: 10000 });
  await expect(page.locator('.flow-steps')).not.toContainText('開發（完整）');
  await toggle.click();
  await expect(page.locator('.flow-steps')).toContainText('開發（完整）');

  // 可以代操作不代表這張卡是 Lead 的流程待辦。
  const inboxLoaded = page.waitForResponse(response => response.url().includes('/api/flow-v2/delegated'));
  await tokenLogin(page, server, lead.token, `/p/${slug}/inbox`);
  await inboxLoaded;
  for (const endpoint of ['/api/flow-qa', '/api/flow-v2/overdue', '/api/flow-v2/delegated']) {
    const result = (await ok(server, lead.token, endpoint)) as { items: Array<{ cardId?: string }> };
    expect(result.items.some(item => item.cardId === cardId)).toBe(false);
  }
  await expect(page.locator('[data-flow-todo]').getByText('route-card')).toHaveCount(0);

  // 同一步換成別人看：灰底、標明輪到誰，不露出原始英文狀態
  await tokenLogin(page, server, dev.token, `/p/${slug}/work#card/${cardId}`);
  await expect(page.locator('[data-flow-stepbox]').first()).toBeVisible({ timeout: 10000 });
  await expect(page.locator('[data-flow-stepbox="quick"]')).toHaveAttribute('data-turn', 'me');
  await expect(page.locator('[data-flow-stepbox="quick"] [data-flow-badge]')).toHaveText('輪到你');
  await expect(page.locator('body')).not.toContainText(/\((passed|waiting|missing)\)/);
});
