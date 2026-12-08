// 原 scripts/flow-report-document-ui-test.js：同名角色／指定人獨立儲存、非負責人標完成、步驟回報附專案文件與下一步縮圖／燈箱（WEB=react 與 WEB=public 共跑）
import { expect } from '@playwright/test';
import { react, test } from './server';
import { ok, tokenLogin } from './settings-helpers';

test('flow-report-document: 同名角色與指定人獨立儲存、步驟回報附專案圖檔與縮圖預覽', async ({
  page,
  server,
}) => {
  test.slow();
  const owner = (await ok(server, null, '/api/join', 'POST', { name: 'Lead', role: 'flow-lead' })) as {
    token: string;
    participant: { participantId: string };
  };
  const member = (await ok(server, null, '/api/join', 'POST', {
    name: 'Reviewer',
    role: 'flow-reviewer',
  })) as {
    token: string;
    participant: { participantId: string };
  };

  const project = (
    (await ok(server, owner.token, '/api/projects')) as { items: Array<{ id: string; slug?: string }> }
  ).items[0]!;
  const P = encodeURIComponent(project.id);
  await ok(server, owner.token, `/api/participants/${member.participant.participantId}/projects`, 'PUT', {
    projects: [project.id],
  });
  const wf = `/api/projects/${P}/workflow`;

  const make = (id: string, name: string, dependsOn: string[], extra: Record<string, unknown> = {}) => ({
    id,
    name,
    dependsOn,
    action: 'custom',
    scope: 'card',
    version: 2,
    skipWhen: 'never',
    assignee: { kind: 'person', id: member.participant.participantId },
    approval: { required: false, count: 1, allowAuthor: false, eligibleIds: [] },
    ...extra,
  });

  await ok(server, owner.token, `/api/projects/${P}/flow-v2`, 'PUT', { on: true });
  const ai = (await ok(server, owner.token, '/api/my-ais', 'POST', {
    name: 'UX',
    projects: [project.id],
    roleKey: 'UX',
    role: 'UX',
    duties: 'x',
    style: 'x',
    autonomy: 'x',
    mustConfirm: 'x',
    handoff: 'x',
  })) as { participantId: string };

  const base = (await ok(server, owner.token, wf)) as { revision: number };
  const set = (steps: ReturnType<typeof make>[], baseRevision = base.revision) =>
    ok(server, owner.token, wf, 'PUT', {
      mode: 'configured',
      baseRevision,
      repositories: [],
      flows: [{ id: 'flow', name: 'Workflow', isDefault: true, emergency: false, cardTypes: [], steps }],
    }) as Promise<{ revision: number; flows: Array<{ steps: Array<{ assignee: unknown }> }> }>;

  const wfResult = await set([
    make('role', 'Design', [], { text: { lines: [{ id: 'owner', text: '@UX 做' }] } }),
    make('picked', 'Explicit person', ['role'], {
      text: {
        lines: [
          { id: 'owner', text: '@UX 做', refs: [{ label: '@UX', kind: 'person', id: ai.participantId }] },
        ],
      },
    }),
  ]);
  expect(wfResult.flows[0]!.steps.map(x => x.assignee)).toEqual([
    { kind: 'role', id: 'UX' },
    { kind: 'person', id: ai.participantId },
  ]);

  await page.setViewportSize({ width: 1280, height: 850 });
  if (react) {
    await tokenLogin(page, server, owner.token, `/p/${project.slug || project.id}/settings/workflow`);
    await page.locator('[data-settings-edit-workflow]').click();
    await page.locator('[data-workflow-save]').click();
    await expect
      .poll(async () => ((await ok(server, owner.token, wf)) as { revision: number }).revision)
      .toBeGreaterThan(wfResult.revision);
    const saved = (await ok(server, owner.token, wf)) as {
      flows: Array<{ steps: Array<{ assignee: unknown }> }>;
    };
    expect(saved.flows[0]!.steps.map(x => x.assignee)).toEqual([
      { kind: 'role', id: 'UX' },
      { kind: 'person', id: ai.participantId },
    ]);
  }

  const rev = ((await ok(server, owner.token, wf)) as { revision: number }).revision;
  await set(
    [
      make('review', 'Manual review', []),
      make('deliver', 'Submit design', ['review'], {
        conditions: {
          pass: [
            {
              id: 'deliverable',
              type: 'check',
              items: [{ key: 'written', ref: 'written:1', label: 'Design file' }],
              onMissing: 'block',
            },
          ],
        },
      }),
      make('check', 'Review design', ['deliver']),
    ],
    rev,
  );

  const card = (await ok(server, owner.token, '/api/cards', 'POST', {
    project: project.id,
    title: 'Design fixture',
    type: '工作',
    ownerId: owner.participant.participantId,
    status: '進行中',
    requestId: 'r605',
  })) as { cardId: string };
  const cardPath = `/api/cards/${card.cardId}`;

  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XbSgAAAAASUVORK5CYII=',
    'base64',
  );
  const up = await fetch(`${server.url}/api/projects/${P}/docs?name=design.png&declared=true`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${owner.token}` },
    body: png,
  });
  expect(up.ok).toBe(true);
  const doc = ((await up.json()) as { doc: { docId: string } }).doc;

  await tokenLogin(page, server, member.token, `/p/${project.slug || project.id}/work#card/${card.cardId}`);
  const doneBtn = page
    .locator('#card-drawer button:not([disabled])')
    .filter({ hasText: /^標完成$/ })
    .first();
  await expect(doneBtn).toBeVisible({ timeout: 10000 });
  await doneBtn.click();
  await expect
    .poll(
      async () =>
        (
          (await ok(server, member.token, cardPath)) as {
            workflow: { steps: Array<{ stepId: string; status: string }> };
          }
        ).workflow.steps.find(x => x.stepId === 'deliver')?.status,
    )
    .toBe('ready');

  const reportBtn = !react
    ? page.locator('[data-act="flow-v2-report"][data-step="deliver"]').first()
    : page.locator('#card-drawer button', { hasText: 'Design file' }).first();
  await expect(reportBtn).toBeVisible({ timeout: 10000 });
  await reportBtn.click();

  const fileChk = page
    .locator('[role="dialog"] label', { hasText: 'design.png' })
    .locator('input[type="checkbox"]')
    .first();
  await expect(fileChk).toBeVisible({ timeout: 8000 });
  await fileChk.click();

  if (!react) {
    await page.locator('#flow-v2-form input[name="f0"]').fill('Fixture image');
    await page.locator('#flow-v2-form').evaluate(f => (f as HTMLFormElement).requestSubmit());
  } else {
    await page.locator('#flow-report-form').evaluate(f => (f as HTMLFormElement).requestSubmit());
  }

  await expect
    .poll(async () => {
      const c = (await ok(server, member.token, cardPath)) as {
        workflow: {
          steps: Array<{
            stepId: string;
            conditions: Array<{ reported?: Array<{ docs?: Array<{ docId: string }> }> }>;
          }>;
        };
      };
      return c.workflow.steps
        .find(x => x.stepId === 'deliver')
        ?.conditions[0]?.reported?.some(r => r.docs?.some(d => d.docId === doc.docId));
    })
    .toBe(true);

  await expect(doneBtn).toBeVisible({ timeout: 10000 });
  await doneBtn.click();
  await expect
    .poll(
      async () =>
        (
          (await ok(server, member.token, cardPath)) as {
            workflow: { steps: Array<{ stepId: string; status: string }> };
          }
        ).workflow.steps.find(x => x.stepId === 'check')?.status,
    )
    .toBe('ready');

  await expect(page.locator('#card-drawer .flow-prev-docs img').first()).toBeVisible({ timeout: 10000 });
  await expect
    .poll(() =>
      page
        .locator('#card-drawer .flow-prev-docs img')
        .first()
        .evaluate(img => (img as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);

  if (react) {
    const link = page.locator('#card-drawer .flow-prev-docs a').first();
    await expect(link).toHaveAttribute('rel', /noopener/);
    const [popup] = await Promise.all([page.waitForEvent('popup'), link.click()]);
    await popup.waitForLoadState();
    expect(popup.url()).toMatch(/^blob:/);
    expect(await popup.evaluate(() => document.contentType)).toBe('image/png');
    await popup.close();
  }
});
