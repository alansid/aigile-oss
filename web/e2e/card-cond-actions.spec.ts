// PLAT-695：卡上輪到人同意的步驟要有「同意」「退回」；平台保護有不同意的三個鈕；狀態用中文（WEB=react 與 WEB=public 共跑）
import { expect } from '@playwright/test';
import { react, test } from './server';
import { ok, tokenLogin } from './settings-helpers';

test('plat695: 卡上同意／退回鈕與中文狀態', async ({ page, server }) => {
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
  };
  const signStep = {
    ...base,
    id: 'sign',
    name: '簽核',
    action: 'custom',
    dependsOn: [],
    conditions: {
      pass: [
        { id: 'a1', type: 'approve', who: [{ kind: 'person', id: lead.id }], back: { to: 'prev', max: 2 } },
      ],
    },
  };
  const commitStep = {
    ...base,
    id: 'commit',
    name: '提交',
    action: 'commit',
    dependsOn: [],
    approval: { required: true, count: 1, allowAuthor: true, eligibleIds: [lead.id] },
  };
  const flow = (id: string, steps: unknown[], isDefault: boolean) => ({
    id,
    name: id,
    isDefault,
    cardTypes: [],
    emergency: false,
    steps,
  });
  await ok(server, lead.token, wf, 'PUT', {
    mode: 'configured',
    baseRevision: ((await ok(server, lead.token, wf)) as { revision: number }).revision,
    repositories: [],
    flows: [flow('sign', [signStep], true), flow('commit', [commitStep], false)],
  });

  const mk = async (title: string) =>
    (
      (await ok(server, lead.token, '/api/cards', 'POST', {
        project: project.id,
        title,
        type: '工作',
        requestId: title,
        ownerId: dev.id,
        status: '進行中',
      })) as { cardId: string }
    ).cardId;
  const slug = encodeURIComponent(project.slug || project.id);
  await page.setViewportSize({ width: 1280, height: 850 });

  // 要人點頭：做的人標完成後，負責人在卡上看到同意、不同意退回
  const signCard = await mk('sign-card');
  await ok(server, dev.token, `/api/cards/${signCard}/steps`, 'POST', { stepId: 'sign', status: 'done' });
  await tokenLogin(page, server, lead.token, `/p/${slug}/work#card/${signCard}`);
  // 舊畫面把同一個人的同意放在審核單（同意／退回在同一張表單）；新畫面直接在條件上
  const agree = page.locator(`[data-act="${react ? 'flow-v2-agree' : 'flow-v2-sheet-ok'}"]`).first();
  await expect(agree).toBeVisible({ timeout: 10000 });
  await expect(
    page.locator(`[data-act="${react ? 'flow-v2-reject' : 'flow-v2-sheet-no'}"]`).first(),
  ).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/\((passed|waiting|missing)\)/);
  await agree.click();
  await expect
    .poll(async () => {
      const c = (await ok(server, lead.token, `/api/cards/${signCard}`)) as {
        workflow: { steps: Array<{ stepId: string; conditions: Array<{ id: string; state: string }> }> };
      };
      return c.workflow.steps.find(s => s.stepId === 'sign')!.conditions.find(x => x.id === 'a1')!.state;
    })
    .toBe('passed');

  // 平台保護：提交交了版本後，負責人有同意與不同意的三個鈕
  const commitCard = await mk('commit-card');
  await ok(server, lead.token, `/api/cards/${commitCard}/flow-version`, 'POST', {
    revision: ((await ok(server, lead.token, wf)) as { revision: number }).revision,
    flowId: 'commit',
    fromStepId: 'commit',
  });
  const sha = 'abcd1234'.repeat(5);
  await ok(server, dev.token, `/api/cards/${commitCard}/steps/commit/report`, 'POST', {
    conditionId: 'sys',
    items: [{ key: 'sha', value: sha }],
  });
  await tokenLogin(page, server, lead.token, `/p/${slug}/work#card/${commitCard}`);
  for (const act of ['flow-v2-pback', 'flow-v2-hold', 'flow-v2-pstop'])
    await expect(page.locator(`[data-act="${act}"]`).first()).toBeVisible({ timeout: 10000 });
  await page.locator('[data-act="flow-v2-hold"]').first().click();
  const field = page.locator('[role="dialog"] textarea:visible, .modal textarea:visible').last();
  await expect(field).toBeVisible({ timeout: 8000 });
  await field.fill('先等一下');
  await field.evaluate(el => (el as HTMLTextAreaElement).form?.requestSubmit());
  await expect
    .poll(async () => {
      const c = (await ok(server, lead.token, `/api/cards/${commitCard}`)) as {
        workflow: { steps: Array<{ stepId: string; held?: unknown }> };
      };
      return !!c.workflow.steps.find(s => s.stepId === 'commit')!.held;
    })
    .toBe(true);
});
