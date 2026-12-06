// 決策點輪到我時，卡上要有選項鈕，按了走 /choose（React 曾讀錯欄位、打錯路徑）
import { expect } from '@playwright/test';
import { react, test } from './server';
import { ok, tokenLogin } from './settings-helpers';

test('決策點選項鈕出現並可選', async ({ page, server }) => {
  test.skip(!react, '只測 React 畫面');
  test.slow();
  const j = (await ok(server, null, '/api/join', 'POST', { name: 'Lead', role: 'PO' })) as {
    token: string;
    participant: { participantId: string };
  };
  const lead = { id: j.participant.participantId, token: j.token };
  const project = (
    (await ok(server, lead.token, '/api/projects')) as { items: Array<{ id: string; slug?: string }> }
  ).items[0]!;
  const P = encodeURIComponent(project.id);
  const wf = `/api/projects/${P}/workflow`;
  await ok(server, lead.token, `/api/projects/${P}/flow-v2`, 'PUT', { on: true });
  const base = {
    scope: 'card',
    version: 2,
    skipWhen: 'never',
    assignee: { kind: 'person', id: lead.id },
    approval: { required: false, count: 1, allowAuthor: true, eligibleIds: [] },
    conditions: { before: [], pass: [] },
  };
  const steps = [
    {
      ...base,
      id: 'pick',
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
      title: 'choose-card',
      type: '工作',
      requestId: 'choose-card',
      ownerId: lead.id,
      status: '進行中',
    })) as { cardId: string }
  ).cardId;
  await tokenLogin(
    page,
    server,
    lead.token,
    `/p/${encodeURIComponent(project.slug || project.id)}/work#card/${cardId}`,
  );
  const box = page.locator('[data-flow-stepbox="pick"]');
  await expect(box.getByRole('button', { name: '完整', exact: true })).toBeVisible({ timeout: 10000 });
  await box.getByRole('button', { name: '快速', exact: true }).click();
  await expect
    .poll(async () => {
      const c = (await ok(server, lead.token, `/api/cards/${cardId}`)) as {
        workflow: { steps: Array<{ stepId: string; status: string }> };
      };
      return c.workflow.steps.find(s => s.stepId === 'pick')!.status;
    })
    .toBe('done');
});
