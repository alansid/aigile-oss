// 卡片那一步還沒輪到就按同意：不用重新整理，請示上就要顯示「不算」
import { expect } from '@playwright/test';
import { test } from './server';
import { call, openApp, requestId, setup } from './board-helpers';

const SHA = 'c3'.repeat(20);

test('太早按的 commit 同意當場顯示不算', async ({ page, server }) => {
  const s = await setup(server);
  const project = (await call(server, s.token, '/api/projects')).items[0].id as string;
  const P = encodeURIComponent(project);
  const step = (id: string, action: string, dependsOn: string[], required: boolean) => ({
    id,
    name: id,
    action,
    dependsOn,
    skipWhen: 'never',
    scope: 'card',
    completion: 'manual',
    when: 'always',
    version: 2,
    assignee: { kind: 'person', id: s.aiId },
    conditions: { before: [], pass: [] },
    approval: { required, count: 1, allowAuthor: true, eligibleIds: [] },
  });
  const { revision } = await call(server, s.token, `/api/projects/${P}/workflow`);
  await call(server, s.token, `/api/projects/${P}/workflow`, 'PUT', {
    mode: 'configured',
    baseRevision: revision,
    repositories: [],
    flows: [
      {
        id: 'main',
        name: '交付',
        cardTypes: [],
        isDefault: true,
        emergency: false,
        steps: [step('dev', 'develop', [], false), step('commit', 'commit', ['dev'], true)],
      },
    ],
  });
  await call(server, s.token, `/api/projects/${P}/flow-v2`, 'PUT', { on: true });
  const card = await call(server, s.ai, '/api/cards', 'POST', {
    project,
    title: '還沒開發完',
    requestId: requestId(),
    ownerId: s.aiId,
    status: '進行中',
  });
  const ask = await call(server, s.ai, '/api/messages', 'POST', {
    project,
    text: `[需確認] ${card.cardId} 先問\n請同意 commit：${SHA}`,
    recipientIds: [s.meId],
    replyFrom: [s.meId],
    cardId: card.cardId,
    requestId: requestId(),
  });

  await openApp(page, server, '/p/main/messages');
  const msg = page.locator(`#msg-${ask.messageId}`);
  await msg.getByRole('button', { name: `同意 commit ${SHA.slice(0, 7)}` }).click();
  await expect(msg.locator('.too-early [data-early]')).toContainText('還沒輪到', { timeout: 10_000 });
});

test('generic approval explains a pending gate, then counts once the gate is ready', async ({
  page,
  server,
}) => {
  const s = await setup(server);
  const project = (await call(server, s.token, '/api/projects')).items[0].id as string;
  const settings = '/api/projects/' + encodeURIComponent(project);
  const step = (id: string, name: string, dependsOn: string[]) => ({
    id,
    name,
    dependsOn,
    action: 'custom',
    scope: 'card',
    version: 2,
    completion: 'manual',
    skipWhen: 'never',
    assignee: { kind: 'person', id: s.aiId },
    approval: { required: false, count: 1, allowAuthor: true, eligibleIds: [] },
  });
  const { revision } = await call(server, s.token, settings + '/workflow');
  await call(server, s.token, settings + '/workflow', 'PUT', {
    mode: 'configured',
    baseRevision: revision,
    repositories: [],
    flows: [
      {
        id: 'main',
        name: '交付',
        cardTypes: [],
        isDefault: true,
        emergency: false,
        steps: [
          step('dev', '開發', []),
          {
            ...step('approval', '交付確認', ['dev']),
            conditions: { pass: [{ id: 'signoff', type: 'approve', who: [{ kind: 'person', id: s.meId }] }] },
          },
        ],
      },
    ],
  });
  await call(server, s.token, settings + '/flow-v2', 'PUT', { on: true });
  const card = await call(server, s.ai, '/api/cards', 'POST', {
    project,
    title: '交付確認測試',
    requestId: requestId(),
    ownerId: s.aiId,
    status: '進行中',
  });
  const cardPath = '/api/cards/' + card.cardId;
  const ask = (label: string) =>
    call(server, s.ai, '/api/messages', 'POST', {
      project,
      text: `[需確認] ${card.cardId} ${label}`,
      requestId: requestId(),
      recipientIds: [s.meId],
      replyFrom: [s.meId],
      cardId: card.cardId,
    });
  const early = await ask('先問交付確認');
  await openApp(page, server, '/p/main/messages');
  const earlyMsg = page.locator(`#msg-${early.messageId}`);
  await earlyMsg.locator('[data-q-send]').click();
  const warning = earlyMsg.locator('.flow-note.warn');
  await expect(warning).toContainText('沒算進流程');
  await expect(warning).toContainText('交付確認');
  await warning.getByText(/到 .*交付確認.*按/).click();
  await expect(page.locator('#card-drawer')).toBeVisible();
  await page.keyboard.press('Escape');

  await call(server, s.ai, cardPath + '/steps', 'POST', { stepId: 'dev', status: 'done' });
  await call(server, s.ai, cardPath + '/steps', 'POST', { stepId: 'approval', status: 'done' });
  const ready = await ask('現在請確認交付');
  await page.reload();
  const readyMsg = page.locator(`#msg-${ready.messageId}`);
  await readyMsg.locator('[data-q-send]').click();
  await expect(readyMsg.locator('.flow-note.ok')).toContainText('已算進流程');
  const detail = await call(server, s.token, cardPath);
  expect(detail.workflow.steps.find((item: { stepId: string }) => item.stepId === 'approval')?.status).toBe(
    'done',
  );
  expect(detail.log.some((entry: { text: string }) => /交付確認.*從第.*則訊息按/.test(entry.text))).toBe(
    true,
  );
});
