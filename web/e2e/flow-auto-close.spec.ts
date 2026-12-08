import { expect } from '@playwright/test';
import { react, test } from './server';
import { ok, tokenLogin } from './settings-helpers';

test('final workflow approval closes the parent while retaining unfinished children', async ({
  page,
  server,
}) => {
  test.skip(!react, 'React UI only');
  const { token, participant } = await ok(server, null, '/api/join', 'POST', { name: 'Lead', role: 'PO' });
  const { id: project, slug } = (await ok(server, token, '/api/projects')).items[0];
  const settings = '/api/projects/' + encodeURIComponent(project);
  await ok(server, token, settings + '/flow-v2', 'PUT', { on: true });
  const workflow = settings + '/workflow';
  const assignee = { kind: 'person', id: participant.participantId };
  await ok(server, token, workflow, 'PUT', {
    mode: 'configured',
    baseRevision: (await ok(server, token, workflow)).revision,
    repositories: [],
    flows: [
      {
        id: 'release',
        name: '部屬流程',
        isDefault: true,
        cardTypes: [],
        emergency: false,
        steps: [
          {
            id: 'finish',
            name: '結案前確認',
            scope: 'card',
            version: 2,
            action: 'custom',
            assignee,
            dependsOn: [],
            completion: 'manual',
            skipWhen: 'never',
            approval: { required: false, count: 1, allowAuthor: true, eligibleIds: [] },
            conditions: {
              pass: [
                {
                  id: 'confirm',
                  type: 'judge',
                  text: '確認完成',
                  judge: { mode: 'human', human: [assignee] },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  const create = (title: string, options = {}) =>
    ok(server, token, '/api/cards', 'POST', {
      project,
      title,
      requestId: title,
      type: '工作',
      ownerId: assignee.id,
      ...options,
    });
  const parent = await create('2.0.5 測試母卡');
  const unfinished = await create('仍在開發的子卡', { parent: parent.cardId });
  const manual = await create('手動管理的子卡', { parent: parent.cardId, flowId: null });
  const path = '/api/cards/' + parent.cardId;
  await ok(server, token, path + '/steps', 'POST', { stepId: 'finish', status: 'done' });
  expect((await ok(server, token, path)).verified).toBeNull();
  await ok(server, token, path + '/steps/finish/judge', 'POST', {
    conditionId: 'confirm',
    result: 'pass',
    reason: '已完成驗收',
  });
  if (!process.env.PLAT784_BEFORE) {
    const card = await ok(server, token, path);
    expect(card.status).toBe('已完成');
    expect(card.verified.by.participantId).toBe('system');
    expect(card.log.filter((entry: { text: string }) => entry.text === '流程走完自動結案')).toHaveLength(1);
    expect(
      card.log.some(
        (entry: { text: string }) =>
          entry.text.includes(unfinished.cardId) && entry.text.includes(manual.cardId),
      ),
    ).toBe(true);
    for (const child of [unfinished, manual]) {
      const value = await ok(server, token, '/api/cards/' + child.cardId);
      expect(value.parent.cardId).toBe(parent.cardId);
      expect(value.status).not.toBe('已完成');
    }
  }
  if (process.env.PLAT784_SHOT) {
    await page.setViewportSize({ width: 1280, height: 900 });
    await tokenLogin(
      page,
      server,
      token,
      '/p/' + encodeURIComponent(slug || project) + '/work#card/' + parent.cardId,
    );
    await expect(page.locator('#card-drawer')).toContainText('2.0.5 測試母卡');
    await page.screenshot({ path: process.env.PLAT784_SHOT });
  }
});
