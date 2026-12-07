// 原 scripts/plat612-switch-version-ui-test.js：流程換版選最後一步、保留已完成／決策與只列被移除步驟（WEB=react 與 WEB=public 共跑）
import { expect } from '@playwright/test';
import { react, test } from './server';
import { ok, tokenLogin } from './settings-helpers';

test('plat612: 換流程選最後一步、保留前段與僅顯示被移除步驟', async ({ page, server }) => {
  test.slow();
  const j = (await ok(server, null, '/api/join', 'POST', { name: 'Lead', role: 'PO' })) as {
    token: string;
    participant: { participantId: string };
  };
  const lead = j.participant.participantId;
  const call = (path: string, method = 'GET', body?: unknown) => ok(server, j.token, path, method, body);

  const project = ((await call('/api/projects')) as { items: Array<{ id: string; slug?: string }> })
    .items[0]!;
  const P = encodeURIComponent(project.id);
  const wf = `/api/projects/${P}/workflow`;

  const step = (id: string, name: string, dependsOn: string[], extra: Record<string, unknown> = {}) => ({
    id,
    name,
    dependsOn,
    action: 'custom',
    scope: 'card',
    version: 2,
    skipWhen: 'never',
    assignee: { kind: 'person', id: lead },
    approval: { required: false, count: 1, allowAuthor: false, eligibleIds: [] },
    ...extra,
  });

  const save = async (p: string, removed: boolean) =>
    call(wf, 'PUT', {
      mode: 'configured',
      baseRevision: ((await call(wf)) as { revision: number }).revision,
      repositories: [],
      flows: [
        {
          id: 'release',
          name: 'Release Flow',
          isDefault: true,
          emergency: false,
          cardTypes: [],
          steps: [
            step(`${p}intake`, 'Intake', []),
            ...(removed ? [step('obsolete', 'Obsolete', ['aintake'])] : []),
            step(`${p}decision`, 'Plan', [removed ? 'obsolete' : `${p}intake`], {
              kind: 'decision',
              decision: {
                options: [
                  { id: `${p}quick`, label: 'Quick' },
                  { id: `${p}full`, label: 'Full' },
                ],
                who: [{ kind: 'person', id: lead }],
              },
            }),
            step(`${p}build`, 'Build', [`${p}decision`], { via: { [`${p}decision`]: [`${p}full`] } }),
            ...(removed ? [step('oldreview', 'Old review', [`${p}build`])] : []),
            step(`${p}close`, 'Close', [removed ? 'oldreview' : `${p}build`]),
          ],
        },
      ],
    });

  await call(`/api/projects/${P}/flow-v2`, 'PUT', { on: true });
  await save('a', true);

  const id = (
    (await call('/api/cards', 'POST', {
      project: project.id,
      title: 'Upgrade regression',
      type: '工作',
      requestId: 'upgrade-test',
      ownerId: lead,
      status: '進行中',
    })) as { cardId: string }
  ).cardId;

  const api = `/api/cards/${id}`;
  const done = (stepId: string) => call(`${api}/steps`, 'POST', { stepId, status: 'done' });
  await call(api);
  await done('aintake');
  await done('obsolete');
  await call(`${api}/steps/adecision/choose`, 'POST', { optionId: 'afull' });
  await done('abuild');
  await save('b', false);

  await page.setViewportSize({ width: 1280, height: 850 });
  await tokenLogin(
    page,
    server,
    j.token,
    `/p/${encodeURIComponent(project.slug || project.id)}/work#card/${id}`,
  );

  if (!react) {
    await page.locator('[data-flow-newer] [data-act="flow-switch"]').click();
    const sel = page.locator('#flow-switch-form select[name="from"]');
    await expect(sel).toBeVisible({ timeout: 8000 });
    await sel.selectOption('bclose');
    await page.locator('[data-switch-ok]').click();
  } else {
    await page.getByTestId('card-flow-section').locator('[data-act="flow-head-more"]').click();
    await page.locator('[data-act="flow-switch-open"]').click();
    const picker = page.locator('button[aria-label^="從哪一步開始"]').first();
    await expect(picker).toBeVisible({ timeout: 8000 });
    await picker.click();
    await page.locator('[role="option"][data-value="bclose"]').click();
    await page.locator('#flow-intervene-form').evaluate(f => (f as HTMLFormElement).requestSubmit());
  }

  await expect
    .poll(
      async () =>
        ((await call(api)) as { workflow: { flowV2: { fromStepId: string } } }).workflow.flowV2.fromStepId,
    )
    .toBe('bclose');
  await expect(page.locator('.flow-removed')).toContainText('Obsolete', { timeout: 8000 });
  await expect(page.locator('.flow-removed li')).toHaveCount(1);

  const card = (await call(api)) as {
    flow: { stepId: string };
    workflow: {
      steps: Array<{ stepId: string; status: string; decision?: { chosen?: { optionId?: string } } }>;
      removed: Array<{ name: string }>;
    };
  };
  expect(card.flow.stepId).toBe('bclose');
  expect(card.workflow.steps.find(s => s.stepId === 'bintake')?.status).toBe('done');
  expect(card.workflow.steps.find(s => s.stepId === 'bbuild')?.status).toBe('done');
  expect(card.workflow.steps.find(s => s.stepId === 'bdecision')?.decision?.chosen?.optionId).toBe('bfull');
  expect(card.workflow.removed.map(s => s.name)).toEqual(['Obsolete']);
});
