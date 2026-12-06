// PLAT-674：部署等人核准時，50 則訊息上限不擋請示／同意、發文 AI 收提醒、看板分開顯示誰在做與等誰核准、核准人待辦可直達步驟
import { expect } from '@playwright/test';
import { test } from './server';
import { ok, tokenLogin } from './settings-helpers';
import { aiToken } from './skill-helpers';

const SHA = '7301d14aabbccddeeff00112233445566778899a';

test('plat-674: 卡片訊息滿 50 則仍可請示與核准、看板分開顯示、待辦直達步驟', async ({ page, server }) => {
  test.slow();
  const admin = await server.createAdmin();
  const me = await ok(server, admin, '/api/me');
  const pj = me.projects[0] as string;
  const P = encodeURIComponent(pj);

  // 建立 REL AI 成員並加入專案
  const rel = await ok(server, admin, '/api/my-ais', 'POST', {
    name: 'REL',
    role: '發布',
    duties: 'x',
    style: 'x',
    autonomy: 'x',
    mustConfirm: 'x',
    handoff: 'x',
    projects: [pj],
  });
  const relId = rel.participantId as string;
  const relToken = aiToken(server, relId);

  // 開啟 flow-v2 並設定含「部署（平台保護需人同意）」步驟的流程
  await ok(server, admin, `/api/projects/${P}/flow-v2`, 'PUT', { on: true });
  const curWf = await ok(server, admin, `/api/projects/${P}/workflow`);
  const flowRes = await ok(server, admin, `/api/projects/${P}/workflow`, 'PUT', {
    mode: 'configured',
    baseRevision: curWf.revision,
    repositories: [],
    flows: [
      {
        id: 'deploy-flow',
        name: '部署流程',
        cardTypes: [],
        isDefault: true,
        emergency: false,
        steps: [
          {
            id: 's-deploy',
            name: '部署',
            action: 'deploy',
            version: 2,
            scope: 'card',
            assignee: { kind: 'person', id: relId },
            completion: 'manual',
            skipWhen: 'never',
            dependsOn: [],
            approval: { required: true, count: 1, allowAuthor: false, eligibleIds: [me.participantId] },
            conditions: {
              before: [],
              pass: [
                {
                  id: 'c1',
                  type: 'check',
                  items: [{ key: 'sha', label: '版本', ref: 'sha' }],
                  onMissing: 'block',
                },
              ],
            },
          },
        ],
      },
    ],
  });
  expect(flowRes.revision).toBeTruthy();

  // 建一張工作卡
  const card = await ok(server, admin, '/api/cards', 'POST', {
    title: 'PLAT-674 測試卡',
    project: pj,
    requestId: 'p674-card',
  });
  const cid = card.cardId as string;

  // 塞滿 50 則關聯訊息，讓下一則觸發 50 則上限 (cardLinked: false)
  for (let i = 0; i < 50; i++) {
    const r = await ok(server, admin, '/api/messages', 'POST', {
      project: pj,
      cardId: cid,
      text: `佔位訊息 ${i + 1}`,
      requestId: `p674-fill-${i}`,
    });
    expect(r.cardLinked).toBe(true);
  }

  // REL 交 SHA
  await ok(server, relToken, `/api/cards/${cid}/steps/s-deploy/report`, 'POST', {
    conditionId: 'c1',
    items: [{ key: 'sha', value: SHA }],
  });

  // REL 在群組發 [需確認]，因滿 50 則應回 cardLinked: false 且帶提醒
  const askRes = await ok(server, relToken, '/api/messages', 'POST', {
    project: pj,
    cardId: cid,
    text: `[需確認] ${cid} 部署\n請同意部署：${SHA}`,
    recipientIds: [me.participantId],
    requestId: 'p674-ask',
  });
  expect(askRes.cardLinked).toBe(false);
  expect((askRes.warnings as string[]).some(w => w.includes('50'))).toBe(true);

  // 卡片 flow 應為 approve、waits 含核准人、doers 含 REL
  const detail = await ok(server, admin, `/api/cards/${cid}`);
  expect(detail.flow.kind).toBe('approve');
  expect(detail.flow.waits.some((w: { participantId: string }) => w.participantId === me.participantId)).toBe(
    true,
  );
  expect(detail.flow.doers.some((d: { participantId: string }) => d.participantId === relId)).toBe(true);

  // 登入管理員看看板與待辦
  await tokenLogin(page, server, admin, `/p/${P}/work`);
  await expect(page.locator('#app')).toContainText('REL 在做 · 等你同意', { timeout: 10000 });

  // 切到「要你處理」，應看得到這張卡的部署核准待辦，點「查看步驟」可開到該步驟與 SHA
  await page.goto(`${server.url}/p/${P}/inbox`);
  const flowTodo = page.locator('[data-flow-todo]');
  await expect(flowTodo).toContainText(cid, { timeout: 10000 });
  await expect(flowTodo).toContainText('部署');
  await flowTodo.locator(`[data-flow-card="${cid}"]`).click();

  const drawer = page.locator('#card-drawer');
  await expect(drawer).toBeVisible({ timeout: 10000 });
  await expect(
    drawer.locator('[data-flow-stepbox="s-deploy"], [data-flow-conds="s-deploy"], .flow-stepbox').first(),
  ).toBeVisible();
  await expect(drawer).toContainText(SHA.slice(0, 7));

  // 管理員在群組回覆該 [需確認]（即使 cardLinked=false 也要算進同意並交回 REL）
  await ok(server, admin, '/api/messages', 'POST', {
    project: pj,
    replyToMessageId: askRes.messageId,
    text: `同意部署：${SHA}`,
    requestId: 'p674-approve-reply',
  });

  // 待辦應自動消失，且卡片 flow 回到 doing（等 REL）
  const after = await ok(server, admin, `/api/cards/${cid}`);
  expect(after.flow.kind).toBe('doing');
  expect(after.flow.waits.some((w: { participantId: string }) => w.participantId === relId)).toBe(true);

  await page.reload();
  await expect(page.locator(`[data-flow-card="${cid}"]`)).toHaveCount(0);
});
