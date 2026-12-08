// PLAT-752：流程編輯器指定成員的步驟顯示名字（不是 p_xxx 代號），「負責」改成選單，存檔格式不變
import { expect } from '@playwright/test';
import { react, test } from './server';
import { ok, tokenLogin } from './settings-helpers';

test('指定成員的步驟顯示名字，用選單改選另一位、存檔後是對的', async ({ page, server }) => {
  test.skip(!react, 'React only');
  await page.setViewportSize({ width: 1280, height: 860 });
  const lead = (await ok(server, null, '/api/join', 'POST', { name: '王主管', role: 'PO' })) as {
    id: string;
    token: string;
  };
  const proj = (await ok(server, lead.token, '/api/projects', 'POST', {
    name: '負責人專案',
    slug: 'owner-752',
  })) as { id: string };
  const pj = encodeURIComponent(proj.id);
  const ai = (await ok(server, lead.token, '/api/my-ais', 'POST', {
    name: '小幫手AI',
    role: 'PG',
    roleKey: 'PG',
    projects: [proj.id],
    duties: 'x',
    style: 'x',
    autonomy: 'x',
    mustConfirm: 'x',
    handoff: 'x',
  })) as { participantId: string };
  const me = (await ok(server, lead.token, '/api/me')) as { participantId: string };
  await ok(server, lead.token, `/api/projects/${pj}/flow-v2`, 'PUT', { on: true });
  const cur = (await ok(server, lead.token, `/api/projects/${pj}/workflow`)) as { revision: number };
  const step = (id: string, name: string, assignee: object, dependsOn: string[] = []) => ({
    id,
    name,
    version: 2,
    action: 'custom',
    scope: 'card',
    dependsOn,
    assignee,
    completion: 'manual',
    approval: { required: false, count: 1, allowAuthor: true, eligibleIds: [] },
  });
  await ok(server, lead.token, `/api/projects/${pj}/workflow`, 'PUT', {
    mode: 'configured',
    baseRevision: cur.revision,
    repositories: [],
    flows: [
      {
        id: 'main',
        name: '預設流程',
        isDefault: true,
        emergency: false,
        cardTypes: ['工作'],
        steps: [
          step('s1', 'PO確認', { kind: 'person', id: me.participantId }),
          step('s2', '開發', { kind: 'role', id: 'PG' }, ['s1']),
        ],
      },
    ],
  });

  await tokenLogin(page, server, lead.token, `/p/${proj.id}/settings/workflow`);
  await page.locator('[data-testid="workflow-edit-btn"]').first().click();
  const modal = page.getByTestId('workflow-editor-modal');
  await expect(modal).toBeVisible();
  // 節點上寫名字，不是 p_ 開頭的代號；角色照舊寫角色
  const node1 = modal.locator('.wf-node[data-step-id="s1"]');
  await expect(node1).toContainText('@王主管');
  await expect(modal).not.toContainText(/p_[A-Za-z0-9]{8,}/);
  await expect(modal.locator('.wf-node[data-step-id="s2"]')).toContainText('@PG');
  // 選這一步：「負責」是選單，不是文字框
  await node1.click();
  const panel = modal.getByTestId('workflow-step-panel');
  const owner = panel.getByTestId('step-owner');
  await expect(owner).toBeVisible();
  await expect(owner.locator('input[type="text"]')).toHaveCount(0);
  await expect(owner).toContainText('王主管');
  await owner.getByRole('button').first().click();
  // 選單有角色、成員（人、AI 分組）
  const menu = page.locator('[role="listbox"], .ui-sel-menu').last();
  await expect(menu).toContainText('PG');
  await expect(menu).toContainText('小幫手AI');
  await menu.getByText('小幫手AI', { exact: true }).click();
  await expect(node1).toContainText('@小幫手AI');
  await page.getByTestId('workflow-editor-save').click();
  await expect(modal).toHaveCount(0);
  // 存的格式不變：{ kind: 'person', id: participantId }
  const saved = (await ok(server, lead.token, `/api/projects/${pj}/workflow`)) as {
    flows: Array<{ steps: Array<{ id: string; assignee: { kind: string; id?: string } }> }>;
  };
  const s1 = saved.flows[0]!.steps.find(s => s.id === 's1')!;
  expect(s1.assignee).toEqual({ kind: 'person', id: ai.participantId });
  expect(saved.flows[0]!.steps.find(s => s.id === 's2')!.assignee).toEqual({ kind: 'role', id: 'PG' });
  // 流程頁唯讀檢視也顯示名字
  await expect(page.getByTestId('workflow-settings-tab')).toContainText('小幫手AI');
  await expect(page.getByTestId('workflow-settings-tab')).not.toContainText(/p_[A-Za-z0-9]{8,}/);
});
