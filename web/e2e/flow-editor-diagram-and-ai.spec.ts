// 流程設定編輯器：n8n 式流程圖主畫面、節點點選連動與「💬 跟 AI 討論」雙入口／提案預覽／匯入／舊紀錄（React 版）
import { expect, type Page } from '@playwright/test';
import { react, test, type Server } from './server';
import { ok, tokenLogin } from './settings-helpers';

interface CreatedAi {
  id: string;
  name: string;
  token: string;
}

async function setupFlowProject(server: Server) {
  const lead = (await ok(server, null, '/api/join', 'POST', { name: 'Lead', role: 'PO' })) as {
    id: string;
    token: string;
  };
  const proj = (await ok(server, lead.token, '/api/projects', 'POST', {
    name: '流程圖與AI專案',
    slug: 'flow-diag-ai',
  })) as { id: string; slug: string };
  const pj = encodeURIComponent(proj.id);

  // 建立一位上線待命的本機 AI，免外部金鑰即可測完整討論與提案回填
  const ai = (await ok(server, lead.token, '/api/my-ais', 'POST', {
    name: '流程顧問AI',
    role: 'PG',
    projects: [proj.id],
    duties: '協助規劃與整理工作流程',
    style: '精簡條列說明提案理由',
    autonomy: '草擬工作流程步驟',
    mustConfirm: '正式寫入設定前需由人類確認',
    handoff: '提案預覽後交由負責人決定是否套用',
  })) as CreatedAi;

  const hb = await fetch(`${server.url}/api/me`, {
    headers: {
      Authorization: `Bearer ${ai.token}`,
      'x-aigile-source': 'watcher',
    },
  });
  expect(hb.ok).toBe(true);

  await ok(server, lead.token, `/api/projects/${pj}/flow-v2`, 'PUT', { on: true });
  const cur = (await ok(server, lead.token, `/api/projects/${pj}/workflow`)) as { revision: number };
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
          {
            id: 's1',
            name: '需求對齊',
            version: 2,
            kind: 'decision',
            action: 'custom',
            scope: 'card',
            dependsOn: [],
            assignee: { kind: 'role', id: 'PO' },
            completion: 'manual',
            approval: { required: false, count: 1, allowAuthor: true, eligibleIds: [] },
            decision: {
              who: [{ kind: 'role', id: 'PO' }],
              options: [
                { id: 'yes', label: '做' },
                { id: 'no', label: '不做', end: true },
              ],
            },
          },
          {
            id: 's2',
            name: '開發實作',
            version: 2,
            action: 'develop',
            scope: 'card',
            dependsOn: ['s1'],
            via: { s1: ['yes'] },
            assignee: { kind: 'role', id: 'PG' },
            completion: 'manual',
            approval: { required: false, count: 1, allowAuthor: true, eligibleIds: [] },
          },
          {
            id: 's3',
            name: '品質檢查',
            version: 2,
            action: 'custom',
            scope: 'card',
            dependsOn: ['s2'],
            assignee: { kind: 'role', id: 'QA' },
            completion: 'manual',
            approval: { required: true, count: 1, allowAuthor: false, eligibleIds: [] },
            text: {
              lines: [
                { id: 'l0', text: '@專案負責人 同意' },
                { id: 'l1', text: '不同意就退回 開發實作' },
              ],
            },
          },
        ],
      },
    ],
  });

  return { lead, proj, pj, ai };
}

async function openEditor(page: Page, server: Server, token: string, slug: string, lang: 'zh' | 'en' = 'zh') {
  await page.evaluate(l => localStorage.setItem('aigile-lang', l), lang);
  await page.goto(`${server.url}/p/${slug}/settings/workflow`);
  const editBtn = page.locator('[data-testid="workflow-edit-btn"]').first();
  await expect(editBtn).toBeVisible({ timeout: 10000 });
  await editBtn.click();
  await expect(page.getByTestId('workflow-editor-modal')).toBeVisible({ timeout: 8000 });
}

test('流程編輯器優先顯示 n8n 流程圖、決策分支、退回虛線與右側連動編輯', async ({ page, server }) => {
  test.skip(!react, 'React 版專屬測試');
  await page.setViewportSize({ width: 1280, height: 860 });
  const { lead, proj } = await setupFlowProject(server);
  await tokenLogin(
    page,
    server,
    lead.token,
    `/p/${encodeURIComponent(proj.slug || proj.id)}/settings/workflow`,
  );
  await openEditor(page, server, lead.token, proj.slug || proj.id, 'zh');

  const modal = page.getByTestId('workflow-editor-modal');
  const map = modal.getByTestId('workflow-map-view');

  // 1. 打開編輯器就直接看到流程圖（不用先點分頁），而且沒有垂直步驟按鈕堆在上面
  await expect(map).toBeVisible();
  await expect(map.locator('.wf-node[data-step-id="s1"]')).toContainText('1 · 需求對齊');
  await expect(map.locator('.wf-pill')).toContainText(['做', '不做']);
  await expect(map.locator('.wf-endp')).toBeVisible();

  // SVG 實線與「不同意就退回」虛線存在
  await expect.poll(() => map.locator('.wf-edges path.go').count()).toBeGreaterThan(0);
  await expect.poll(() => map.locator('.wf-edges path.bk').count()).toBeGreaterThan(0);

  // 2. 點流程圖節點立即連動右側步驟面板；改名同步反映到流程圖上
  await map.locator('.wf-node[data-step-id="s2"]').click();
  const sidePanel = modal.getByTestId('workflow-step-panel');
  await expect(sidePanel).toBeVisible();
  const nameInput = sidePanel.locator('label', { hasText: '步驟名稱' }).locator('input');
  await nameInput.fill('開發與單元測試');
  await expect(map.locator('.wf-node[data-step-id="s2"]')).toContainText('開發與單元測試');

  // 3. 展開「套用常見範本」：確認「取代現在的流程」勾選框與文字在同一水平列
  const tplFold = modal.locator('details.wf-template-fold');
  await tplFold.locator('summary').click();
  const replaceLabel = tplFold.locator('label.flow-chk');
  const chk = replaceLabel.locator('input[type="checkbox"]');
  await expect(chk).toBeVisible();
  const box = await replaceLabel.evaluate(el => {
    const input = el.querySelector('input')!.getBoundingClientRect();
    const label = el.getBoundingClientRect();
    return {
      inputCenterY: input.top + input.height / 2,
      labelCenterY: label.top + label.height / 2,
      inputLeft: input.left,
      labelRight: label.right,
    };
  });
  expect(Math.abs(box.inputCenterY - box.labelCenterY)).toBeLessThan(12);
  expect(box.inputLeft).toBeLessThan(box.labelRight - 40);

  // 4. 英文深色主題可切換並正確渲染
  await page.locator('[data-close]').click();
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await openEditor(page, server, lead.token, proj.slug || proj.id, 'en');
  await expect(page.getByTestId('workflow-map-view')).toBeVisible();
  await expect(page.getByTestId('wf-view-map')).toHaveText('Map');
  await expect(page.getByTestId('flow-ai-open')).toContainText('Chat with AI');
});

test('💬 跟 AI 討論雙入口、未儲存提示、提案預覽與放進流程但不直接覆蓋存檔', async ({ page, server }) => {
  test.skip(!react, 'React 版專屬測試');
  test.slow();
  await page.setViewportSize({ width: 1280, height: 860 });
  const { lead, proj, pj, ai } = await setupFlowProject(server);
  await tokenLogin(
    page,
    server,
    lead.token,
    `/p/${encodeURIComponent(proj.slug || proj.id)}/settings/workflow`,
  );
  await openEditor(page, server, lead.token, proj.slug || proj.id, 'zh');

  const modal = page.getByTestId('workflow-editor-modal');

  // 1. 新增空流程 → 流程圖空狀態應同時有「💬 跟 AI 討論」與「＋ 加第一步」雙入口
  await modal.locator('.workflow-flow-list').getByRole('button', { name: '＋ 新增流程' }).click();
  await expect(modal.getByTestId('flow-ai-empty')).toBeVisible();
  await expect(modal.getByTestId('flow-ai-open')).toBeVisible();

  // 從空狀態按鈕打開 AI 討論抽屜，測完入口後移除這條空流程避免擋住主流程存檔
  await modal.getByTestId('flow-ai-empty').click();
  const aiPanel = modal.getByTestId('flow-ai-panel');
  await expect(aiPanel).toBeVisible();
  await modal.locator('[data-wf-remove-flow]').click();
  await page.locator('.confirm-root [data-ok]').click();

  // 切回預設流程並先改未被引用的步驟名（s3 品質檢查），確認未儲存提醒與「先儲存再談」成功且不關閉視窗
  await modal.locator('nav [role="tab"]', { hasText: '預設流程' }).click();
  await modal.getByTestId('workflow-map-view').locator('.wf-node[data-step-id="s3"]').click();
  await modal
    .getByTestId('workflow-step-panel')
    .locator('label', { hasText: '步驟名稱' })
    .locator('input')
    .fill('品質與驗收檢查');
  await modal.getByTestId('flow-ai-open').click();
  await expect(aiPanel).toContainText('左邊有還沒儲存的改動');
  await aiPanel.getByRole('button', { name: '先儲存再談' }).click();
  await expect(modal.locator('[role="alert"]')).toHaveCount(0);
  await expect(aiPanel).not.toContainText('左邊有還沒儲存的改動');
  await expect(modal).toBeVisible();

  // 2. 選在線本機 AI 送出一句話 → 本機 AI 回 propose_flow → 左側顯示預覽與「放進流程」
  const select = aiPanel.locator('select');
  await expect(select.locator('option:checked')).toContainText('流程顧問AI');
  await aiPanel.locator('textarea').fill('幫我重排成設計檢查、AI 決策、QA 壓測三步驟');
  await aiPanel.locator('button[type="submit"]').click();
  await expect(aiPanel).toContainText(`等 ${ai.name} 回`);

  const askRes = await fetch(`${server.url}/api/projects/${pj}/flow-ai/ask`, {
    headers: { Authorization: `Bearer ${ai.token}` },
  });
  expect(askRes.ok).toBe(true);
  const askJson = (await askRes.json()) as { waitId: string };

  const replyRes = await fetch(`${server.url}/api/projects/${pj}/flow-ai/reply`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${ai.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      waitId: askJson.waitId,
      op: 'propose',
      why: '把檢查與決策拆開',
      steps: [
        { name: 'AI 設計檢查', kind: 'custom', lines: ['@PG 做設計檢查'] },
        {
          name: 'AI 驗收決策',
          kind: 'decision',
          answers: [{ label: '通過' }, { label: '退回', end: true }],
          lines: ['@PO 選'],
        },
        { name: 'AI 壓測', kind: 'custom', after: ['AI 設計檢查'], lines: ['@QA 壓測'] },
      ],
    }),
  });
  expect(replyRes.ok).toBe(true);

  const map = modal.getByTestId('workflow-map-view');
  await expect(map.getByTestId('flow-ai-preview-bar')).toBeVisible({ timeout: 10000 });
  await expect(map).toContainText('AI 設計檢查');
  await expect(map).toContainText('AI 壓測');

  // 切換「看現在的」/「看 AI 提的」
  await map.getByRole('button', { name: '看現在的' }).click();
  await expect(map).toContainText('品質與驗收檢查');
  await map.getByRole('button', { name: '看 AI 提的' }).click();
  await expect(map).toContainText('AI 設計檢查');

  // 點「放進流程」只放進草稿，還沒按「儲存」時資料庫仍是原本步驟
  await map.getByRole('button', { name: '放進流程' }).click();
  await expect(map.getByTestId('flow-ai-preview-bar')).toHaveCount(0);
  await expect(map).toContainText('AI 設計檢查');

  const beforeSave = (await ok(server, lead.token, `/api/projects/${pj}/workflow`)) as {
    flows: Array<{ steps: Array<{ name: string }> }>;
  };
  expect(beforeSave.flows[0]!.steps.map(s => s.name)).toContain('品質與驗收檢查');
  expect(beforeSave.flows[0]!.steps.map(s => s.name)).not.toContain('AI 設計檢查');

  // 按「儲存」才正式存檔
  await page.getByTestId('workflow-editor-save').click();
  await expect(modal).toHaveCount(0);
  const afterSave = (await ok(server, lead.token, `/api/projects/${pj}/workflow`)) as {
    flows: Array<{ steps: Array<{ name: string }> }>;
  };
  expect(afterSave.flows[0]!.steps.map(s => s.name)).toContain('AI 設計檢查');

  // 3. 重新打開檢查「⋯ › 舊討論」與「清除紀錄」
  await page.locator('[data-testid="workflow-edit-btn"]').first().click();
  await expect(modal).toBeVisible();
  await modal.getByTestId('flow-ai-open').click();
  await aiPanel.getByTestId('flow-ai-menu').click();
  await page.getByTestId('flow-ai-history-btn').click();
  await expect(aiPanel.locator('.fai-history-row')).toContainText('幫我重排成設計檢查');
  await aiPanel.getByTestId('flow-ai-menu').click();
  await page.getByTestId('flow-ai-clear-btn').click();
  await page.locator('.confirm-root [data-ok]').click();
  await expect(aiPanel).not.toContainText('幫我重排成設計檢查');
});
