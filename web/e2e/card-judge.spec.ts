// 卡片步驟檢查項目（type: judge）的人類判定：通過直打 /judge；退回需填寫原因彈窗並打 /judge
import { expect } from '@playwright/test';
import { react, test } from './server';
import { ok, tokenLogin } from './settings-helpers';

async function setupJudgeFixture(server: Parameters<typeof ok>[0], aiJudge = false) {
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
  const judge = aiJudge
    ? ((await ok(server, lead.token, '/api/my-ais', 'POST', {
        name: 'FixtureAI',
        role: 'PG',
        roleKey: 'PG',
        projects: [project.id],
        duties: 'check',
        style: 'check',
        autonomy: 'check',
        mustConfirm: 'check',
        handoff: 'check',
      })) as { participantId: string; token: string })
    : null;

  const base = {
    scope: 'card',
    version: 2,
    skipWhen: 'never',
    assignee: { kind: 'person', id: dev.id },
    approval: { required: false, count: 1, allowAuthor: true, eligibleIds: [] },
  };
  const workStep = {
    ...base,
    id: 'work',
    name: '實作',
    action: 'custom',
    dependsOn: [],
  };
  const judgeStep = {
    ...base,
    id: 'verify',
    name: '驗收',
    action: 'custom',
    dependsOn: ['work'],
    conditions: {
      pass: [
        {
          id: 'j1',
          type: 'judge',
          text: '確認畫面與操作正常',
          judge: judge
            ? { mode: 'ai', ai: [{ kind: 'person', id: judge.participantId }] }
            : { mode: 'human', human: [{ kind: 'person', id: lead.id }] },
          back: { to: 'prev', max: 2 },
        },
      ],
    },
  };
  await ok(server, lead.token, wf, 'PUT', {
    mode: 'configured',
    baseRevision: ((await ok(server, lead.token, wf)) as { revision: number }).revision,
    repositories: [],
    flows: [
      {
        id: 'judge-flow',
        name: 'judge-flow',
        isDefault: true,
        cardTypes: [],
        emergency: false,
        steps: [workStep, judgeStep],
      },
    ],
  });

  const createReadyCard = async (title: string) => {
    const cardId = (
      (await ok(server, lead.token, '/api/cards', 'POST', {
        project: project.id,
        title,
        type: '工作',
        requestId: title,
        ownerId: dev.id,
        status: '進行中',
      })) as { cardId: string }
    ).cardId;
    await ok(server, dev.token, `/api/cards/${cardId}/steps`, 'POST', { stepId: 'work', status: 'done' });
    await ok(server, dev.token, `/api/cards/${cardId}/steps`, 'POST', { stepId: 'verify', status: 'done' });
    return cardId;
  };

  return { lead, dev, judge, slug: encodeURIComponent(project.slug || project.id), createReadyCard };
}

test('project lead can allow an AI check with a reason', async ({ page, server }) => {
  test.skip(!react, 'React UI only');
  const { lead, dev, judge, slug, createReadyCard } = await setupJudgeFixture(server, true);
  const cardId = await createReadyCard('manager-allows-ai-check');
  const endpoint = `/api/cards/${cardId}/steps/verify/judge`;
  const vote = (token: string) =>
    fetch(server.url + endpoint, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ conditionId: 'j1', result: 'pass', reason: 'fixture', managerOverride: true }),
    });
  expect((await vote(dev.token)).status).toBe(403);
  if (judge?.token) expect((await vote(judge.token)).status).toBe(403);
  await page.setViewportSize({ width: 1280, height: 850 });
  await tokenLogin(page, server, lead.token, `/p/${slug}/work#card/${cardId}`);
  const step = page.locator('[data-flow-stepbox=verify]');
  await expect(step.getByRole('button', { name: '放行', exact: true })).toBeVisible();
  await expect(step.getByRole('button', { name: '退回', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1280);
  await step.getByRole('button', { name: '放行', exact: true }).click();
  const form = page.locator('#flow-judge-form');
  const submit = page.locator('button[type="submit"][form="flow-judge-form"]');
  await expect(submit).toBeDisabled();
  await form.locator('textarea').fill('已人工確認測試結果');
  await submit.click();
  await expect
    .poll(async () => JSON.stringify(await ok(server, lead.token, `/api/cards/${cardId}`)))
    .toContain('負責人放行：符合：已人工確認測試結果');
  expect((await vote(lead.token)).status).toBe(409);
});

test('card judge: 人類按通過呼叫 /judge 並通過檢查項目', async ({ page, server }) => {
  test.skip(!react, 'React UI only');
  test.slow();
  const { lead, slug, createReadyCard } = await setupJudgeFixture(server);
  const cardId = await createReadyCard('judge-pass-card');

  await page.setViewportSize({ width: 1280, height: 850 });
  await tokenLogin(page, server, lead.token, `/p/${slug}/work#card/${cardId}`);

  const passBtn = page.locator('[data-act="flow-judge-pass"]').first();
  await expect(passBtn).toBeVisible({ timeout: 10000 });
  await passBtn.click();

  await expect
    .poll(async () => {
      const c = (await ok(server, lead.token, `/api/cards/${cardId}`)) as {
        workflow: { steps: Array<{ stepId: string; conditions: Array<{ id: string; state: string }> }> };
      };
      return c.workflow.steps.find(s => s.stepId === 'verify')!.conditions.find(x => x.id === 'j1')!.state;
    })
    .toBe('passed');
});

test('card judge: 人類按退回需填寫原因彈窗並退回上一步', async ({ page, server }) => {
  test.skip(!react, 'React UI only');
  test.slow();
  const { lead, slug, createReadyCard } = await setupJudgeFixture(server);
  const cardId = await createReadyCard('judge-fail-card');

  await page.setViewportSize({ width: 1280, height: 850 });
  await tokenLogin(page, server, lead.token, `/p/${slug}/work#card/${cardId}`);

  const failBtn = page.locator('[data-act="flow-judge-fail"]').first();
  await expect(failBtn).toBeVisible({ timeout: 10000 });
  await failBtn.click();

  const form = page.locator('#flow-judge-form');
  await expect(form).toBeVisible({ timeout: 5000 });
  const submitBtn = page.locator('button[type="submit"][form="flow-judge-form"]');
  await expect(submitBtn).toBeDisabled();

  await form.locator('textarea').fill('畫面跑版需調整');
  await expect(submitBtn).toBeEnabled();
  await submitBtn.click();
  await expect(form).toBeHidden({ timeout: 5000 });

  await expect
    .poll(async () => {
      const c = (await ok(server, lead.token, `/api/cards/${cardId}`)) as {
        workflow: { steps: Array<{ stepId: string; status: string }> };
      };
      return {
        work: c.workflow.steps.find(s => s.stepId === 'work')!.status,
        verify: c.workflow.steps.find(s => s.stepId === 'verify')!.status,
      };
    })
    .toEqual({ work: 'ready', verify: 'pending' });
});
