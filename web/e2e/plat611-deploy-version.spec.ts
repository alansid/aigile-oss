// 原 scripts/plat611-deploy-version-ui-test.js：部署步驟直接交版與繼承 pushMain 版本、核准與結案（WEB=react 與 WEB=public 共跑）
import { expect } from '@playwright/test';
import { react, test } from './server';
import { ok, tokenLogin } from './settings-helpers';

test('plat611: 直接與繼承部署版本（SHA）、核准與結案', async ({ page, server }) => {
  test.slow();
  const leadJoin = (await ok(server, null, '/api/join', 'POST', { name: 'Lead', role: 'PO' })) as {
    token: string;
    participant: { participantId: string };
  };
  const relJoin = (await ok(server, null, '/api/join', 'POST', { name: 'Release', role: 'REL' })) as {
    token: string;
    participant: { participantId: string };
  };
  const lead = { id: leadJoin.participant.participantId, token: leadJoin.token };
  const rel = { id: relJoin.participant.participantId, token: relJoin.token };

  const project = (
    (await ok(server, lead.token, '/api/projects')) as { items: Array<{ id: string; slug?: string }> }
  ).items[0]!;
  await ok(server, lead.token, `/api/participants/${rel.id}/projects`, 'PUT', {
    projects: [project.id],
  });
  const P = encodeURIComponent(project.id);
  const wf = `/api/projects/${P}/workflow`;
  await ok(server, lead.token, `/api/projects/${P}/flow-v2`, 'PUT', { on: true });

  const step = (id: string, action: string, dependsOn: string[]) => ({
    id,
    name: id,
    action,
    dependsOn,
    scope: 'card',
    version: 2,
    skipWhen: 'never',
    assignee: { kind: 'person', id: rel.id },
    approval: { required: true, count: 1, allowAuthor: true, eligibleIds: [lead.id] },
  });
  const flow = (id: string, steps: ReturnType<typeof step>[], isDefault: boolean) => ({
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
    flows: [
      flow('only', [step('deploy', 'deploy', [])], true),
      flow('pair', [step('push', 'pushMain', []), step('deploy', 'deploy', ['push'])], false),
    ],
  });

  const mk = async (title: string) =>
    (
      (await ok(server, lead.token, '/api/cards', 'POST', {
        project: project.id,
        title,
        type: '工作',
        requestId: title,
        ownerId: rel.id,
        status: '進行中',
      })) as { cardId: string }
    ).cardId;

  const id = await mk('direct-release');
  type CardResp = {
    status: string;
    workflow: {
      steps: Array<{
        stepId: string;
        conditions: Array<{
          id: string;
          canReportSha?: boolean;
          sha?: string;
          approval?: { done?: boolean };
        }>;
      }>;
    };
  };
  const card = (who: { token: string }, cid: string) =>
    ok(server, who.token, `/api/cards/${cid}`) as Promise<CardResp>;
  const cond = (c: CardResp, stepId: string) =>
    c.workflow.steps.find(s => s.stepId === stepId)!.conditions.find(cnd => cnd.id === 'sys')!;
  const sha = 'abcd1234'.repeat(5);

  const report = (cid: string, stepId: string) =>
    ok(server, rel.token, `/api/cards/${cid}/steps/${stepId}/report`, 'POST', {
      conditionId: 'sys',
      items: [{ key: 'sha', value: sha }],
    });
  const approve = (cid: string, stepId: string) =>
    ok(server, lead.token, `/api/cards/${cid}/steps/${stepId}/protect`, 'POST', { choice: 'approve', sha });
  const done = (cid: string, stepId: string) =>
    ok(server, rel.token, `/api/cards/${cid}/steps`, 'POST', { stepId, status: 'done', sha });

  expect(cond(await card(rel, id), 'deploy').canReportSha).toBe(true);
  expect(cond(await card(lead, id), 'deploy').sha).toBeUndefined();

  const pair = await mk('inherited-release');
  await ok(server, lead.token, `/api/cards/${pair}/flow-version`, 'POST', {
    revision: ((await ok(server, lead.token, wf)) as { revision: number }).revision,
    flowId: 'pair',
    fromStepId: 'push',
  });
  await report(pair, 'push');
  await approve(pair, 'push');
  await done(pair, 'push');
  expect(cond(await card(lead, pair), 'deploy').sha).toBe(sha);
  await approve(pair, 'deploy');
  await done(pair, 'deploy');
  expect((await card(lead, pair)).status).toBe('已完成');

  const cardPath = `/p/${encodeURIComponent(project.slug || project.id)}/work#card/${id}`;
  await page.setViewportSize({ width: 1280, height: 850 });
  await tokenLogin(page, server, rel.token, cardPath);

  await page
    .locator('button', { hasText: /^交版本/ })
    .first()
    .click();
  const field = page.locator('[role="dialog"] input:visible, [role="dialog"] textarea:visible').last();
  await expect(field).toBeVisible({ timeout: 8000 });
  await field.fill(sha);
  await field.evaluate(el => (el as HTMLInputElement).form?.requestSubmit());
  await expect.poll(async () => cond(await card(lead, id), 'deploy').sha).toBe(sha);

  await tokenLogin(page, server, lead.token, cardPath);
  const approveBtn = react
    ? page
        .locator('button:not([disabled])', { hasText: /^同意 deploy/ })
        .filter({ hasText: 'abcd123' })
        .first()
    : page.locator('[data-act="flow-v2-papprove"][data-step="deploy"]').first();
  await expect(approveBtn).toBeVisible({ timeout: 10000 });
  await approveBtn.click();
  await expect.poll(async () => cond(await card(rel, id), 'deploy').approval?.done).toBe(true);

  await tokenLogin(page, server, rel.token, cardPath);
  const doneBtn = page
    .locator('button:not([disabled])')
    .filter({ hasText: /^標完成$/ })
    .first();
  await expect(doneBtn).toBeVisible({ timeout: 10000 });
  await doneBtn.click();
  await expect.poll(async () => (await card(lead, id)).status).toBe('已完成');
});
