// 卡片流程區統一版面：左色條外框、狀態徽章、明確「輪到：」、選項間距 >= 10px、代理操作說明、AI 等待提示、管理動作與次要動作收進 ⋯
import { expect } from '@playwright/test';
import { react, test } from './server';
import { noHScroll, ok, tokenLogin } from './settings-helpers';

test('flow-area-unified-layout: 步驟統一版面、問句不重複、選項鈕間距、⋯ 選單與多狀態（中亮／英暗）', async ({
  page,
  server,
}) => {
  test.skip(!react, '統一流程區版面只在 React 畫面');
  test.slow();

  const join = async (name: string, role: string) => {
    const j = (await ok(server, null, '/api/join', 'POST', { name, role })) as {
      token: string;
      participant: { participantId: string };
    };
    return { id: j.participant.participantId, token: j.token };
  };
  const lead = await join('劉昱志', 'PO');
  const dev = await join('開發小陳', 'PG');
  const project = (
    (await ok(server, lead.token, '/api/projects')) as {
      items: Array<{ id: string; slug?: string; name?: string }>;
    }
  ).items[0]!;
  const slug = encodeURIComponent(project.slug || project.id);
  await ok(server, lead.token, `/api/participants/${dev.id}/projects`, 'PUT', { projects: [project.id] });

  const ai = (await ok(server, lead.token, '/api/my-ais', 'POST', {
    projects: [project.id],
    roleKey: 'PG',
    role: '程式開發',
    name: 'AI審碼',
    duties: 'review',
    style: 'concise',
    autonomy: 'high',
    mustConfirm: 'none',
    handoff: 'report',
  })) as { participantId: string };

  const P = encodeURIComponent(project.id);
  await ok(server, lead.token, `/api/projects/${P}/flow-v2`, 'PUT', { on: true });
  const wf = (await ok(server, lead.token, `/api/projects/${P}/workflow`)) as { revision: number };
  await ok(server, lead.token, `/api/projects/${P}/workflow`, 'PUT', {
    mode: 'configured',
    confirmProjectName: project.name || project.id,
    baseRevision: wf.revision,
    repositories: [],
    flows: [
      {
        id: 'main',
        name: '標準開發流程',
        isDefault: true,
        cardTypes: [],
        emergency: false,
        steps: [
          {
            id: 'work',
            name: '開發',
            action: 'custom',
            version: 2,
            scope: 'card',
            completion: 'manual',
            skipWhen: 'never',
            assignee: { kind: 'person', id: lead.id },
            approval: { required: false, count: 1, allowAuthor: true, eligibleIds: [] },
            dependsOn: [],
          },
        ],
      },
    ],
  });

  const card = (await ok(server, lead.token, '/api/cards', 'POST', {
    project: project.id,
    title: '流程區統一版面驗證卡',
    ownerId: lead.id,
    status: '進行中',
    requestId: `req_unified_${Date.now()}`,
  })) as { cardId: string };

  await page.route(`**/api/cards/${encodeURIComponent(card.cardId)}`, async route => {
    const res = await route.fetch();
    const json = (await res.json()) as Record<string, unknown>;
    const workflow = (json.workflow as Record<string, unknown>) || {};
    const flowV2 = (workflow.flowV2 as Record<string, unknown>) || {};
    const steps = [
      {
        stepId: 'decide-mine',
        name: '決策點等你選',
        status: 'ready',
        canMark: true,
        canAssign: true,
        decision: {
          open: true,
          canChoose: true,
          question: '決策點等你選',
          options: [
            { id: 'a', label: 'A. 重做這張' },
            { id: 'b', label: 'B. 按原本這版修' },
          ],
          who: [{ participantId: lead.id, name: '劉昱志' }],
        },
      },
      {
        stepId: 'decide-proxy',
        name: '決策確認',
        status: 'ready',
        canMark: true,
        canAssign: true,
        decision: {
          open: true,
          canChoose: true,
          question: '要走方案一還是方案二？',
          options: [
            { id: 'o1', label: '方案一' },
            { id: 'o2', label: '方案二' },
          ],
          who: [{ participantId: dev.id, name: '開發小陳' }],
        },
      },
      {
        stepId: 'ai-review',
        name: '審碼',
        status: 'review',
        canMark: true,
        canAssign: true,
        doer: { participantId: ai.participantId, name: 'AI審碼', memberType: 'ai' },
      },
      {
        stepId: 'need-sha',
        name: '送測前交版',
        status: 'ready',
        canMark: true,
        canAssign: true,
        doer: { participantId: lead.id, name: '劉昱志', memberType: 'human' },
        conditions: [
          {
            id: 'chk_sha',
            type: 'check',
            state: 'waiting',
            canReport: true,
            missing: ['sha'],
            items: [
              { key: 'sha', ref: 'sha', label: '版本（SHA）' },
              { key: 'diff', ref: 'diff', label: '程式比較' },
            ],
          },
        ],
      },
      {
        stepId: 'intake-confirm',
        name: '確認需求草稿',
        status: 'ready',
        canMark: true,
        canAssign: true,
        doer: { participantId: ai.participantId, name: 'AI審碼', memberType: 'ai' },
        actions: [
          {
            id: 'qa1',
            type: 'intake',
            state: 'confirming',
            openId: 'qa_open_1',
            canConfirm: true,
            rounds: [
              {
                id: 'r1',
                kind: 'draft',
                text: '1. 移除步驟框黃底，統一改成白底與 3px 左色條。\n2. 選項鈕保持 10px 間距。\n3. 管理與次要動作收進 ⋯ 選單。',
              },
            ],
          },
        ],
      },
    ];
    json.workflow = {
      ...workflow,
      flowName: '標準開發流程',
      revision: 3,
      steps,
      flowV2: {
        ...flowV2,
        revision: 3,
        canIntervene: true,
        steps,
      },
    };
    await route.fulfill({ response: res, json });
  });

  // 一、中文淺色（1280px）
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => {
    if (!localStorage.getItem('aigile-lang')) localStorage.setItem('aigile-lang', 'zh');
    if (!localStorage.getItem('aigile-theme')) localStorage.setItem('aigile-theme', 'light');
  });
  await tokenLogin(page, server, lead.token, `/p/${slug}/work#card/${card.cardId}`);

  const flow = page.getByTestId('card-flow-section');
  await expect(flow).toBeVisible({ timeout: 10_000 });

  // 1. 決策點等你選：題目不重複、10px 間距、只留一處「輪到誰」（徽章「等你選」，不另行重複「輪到：你」）
  const dMine = flow.locator('[data-flow-stepbox="decide-mine"]');
  await expect(dMine).toBeVisible();
  await expect(dMine).toHaveAttribute('data-turn', 'me');
  await expect(dMine).toHaveAttribute('data-strip', 'mine');
  await expect(dMine.locator('[data-flow-badge]')).toHaveText('等你選');
  await expect(dMine.locator('[data-flow-turn]')).toHaveCount(0);
  await expect(dMine.locator('[data-flow-decision-note]')).toHaveText('選了就照那條路走。');
  await expect(dMine.getByText('決策點等你選')).toHaveCount(1);

  const optBtns = dMine.locator('[data-flow-decision-acts] button');
  await expect(optBtns).toHaveCount(2);
  const r0 = await optBtns.nth(0).boundingBox();
  const r1 = await optBtns.nth(1).boundingBox();
  expect(r0 && r1 ? r1.x - (r0.x + r0.width) : 0).toBeGreaterThanOrEqual(9.5);
  await expect(dMine.getByRole('button', { name: '標完成' })).toHaveCount(0);

  // 2. 負責人代人操作：灰左條 + 徽章不重複寫人名、只留「輪到：@開發小陳（你也可以代為處理）」+ 題目只出現一次
  const dProxy = flow.locator('[data-flow-stepbox="decide-proxy"]');
  await expect(dProxy).toHaveAttribute('data-turn', 'other');
  await expect(dProxy).toHaveAttribute('data-strip', 'others');
  await expect(dProxy.locator('[data-flow-badge]')).toHaveText('等人選');
  await expect(dProxy.locator('[data-flow-turn]')).toContainText('輪到：@開發小陳');
  await expect(dProxy.locator('[data-flow-turn]')).toContainText('（你也可以代為處理）');
  await expect(dProxy.getByText('要走方案一還是方案二？')).toHaveCount(1);

  // 3. AI 處理中：藍左條 + 提示文字 + 不露出直接「標完成」
  const aiBox = flow.locator('[data-flow-stepbox="ai-review"]');
  await expect(aiBox).toHaveAttribute('data-strip', 'ai');
  await expect(aiBox.locator('[data-flow-badge]')).toHaveText('AI 處理中');
  await expect(aiBox.locator('[data-flow-turn]')).toContainText('@AI審碼');
  await expect(aiBox.locator('[data-flow-ai-hint]')).toContainText('AI 做完會自己往下；你不用按');
  await expect(aiBox.getByRole('button', { name: '標完成' })).toHaveCount(0);

  // 4. 缺版本 SHA：只見主動作「交版本…」
  const shaBox = flow.locator('[data-flow-stepbox="need-sha"]');
  await expect(shaBox.locator('[data-act="flow-report-sha"]')).toHaveText('交版本…');
  await expect(shaBox.getByRole('button', { name: '標完成' })).toHaveCount(0);

  // 5. 收件草稿完整顯示不截成單行，且主鈕「確認並鎖版」在左、「退回改…」在右
  const intakeBox = flow.locator('[data-flow-stepbox="intake-confirm"]');
  const draft = intakeBox.locator('.qa-draft');
  await expect(draft).toContainText('3. 管理與次要動作收進 ⋯ 選單。');
  const draftBox = await draft.boundingBox();
  expect(draftBox?.height ?? 0).toBeGreaterThan(48);
  const confirmBox = await intakeBox.locator('[data-qa="confirm"]').boundingBox();
  const fixBox = await intakeBox.locator('[data-qa="fix"]').boundingBox();
  expect(confirmBox && fixBox ? confirmBox.x < fixBox.x : false).toBe(true);

  // 6. 流程區標題右側的管理動作收進 ⋯ 選單，「結案」紅字在最後
  //    （「改需求」不在選單：伺服器沒有 flow-revise，上游改版只在有階段連結的卡上顯示，見 card-flow-api.spec）
  await expect(flow.locator('.flow-head').getByRole('button', { name: '換流程' })).toHaveCount(0);
  await flow.locator('[data-act="flow-head-more"]').click();
  await expect(page.locator('[data-act="flow-switch-open"]')).toBeVisible();
  await expect(page.locator('[data-act="flow-pause-open"]')).toBeVisible();
  await expect(page.locator('[data-act="flow-jump-open"]')).toBeVisible();
  await expect(page.locator('[data-act="flow-revise-open"]')).toHaveCount(0);
  await expect(page.locator('[data-act="flow-close"]')).toHaveClass(/flow-menu-danger/);
  await page.keyboard.press('Escape');

  // 7. 步驟次要動作（提問／改派／標完成）收進步驟自己的 ⋯
  await dMine.locator('[data-act="flow-step-more"]').click();
  await expect(page.locator('[data-act="flow-step-mark-done"]')).toBeVisible();
  await expect(page.locator('[data-act="flow-step-ask"]')).toBeVisible();
  await expect(page.locator('[data-act="flow-step-assign"]')).toBeVisible();
  await page.keyboard.press('Escape');

  // PLAT-733：步驟提問要真的送得出去（發一則掛在卡上的訊息），送出後視窗關閉並有提示
  await dMine.locator('[data-act="flow-step-more"]').click();
  await page.locator('[data-act="flow-step-ask"]').click();
  await page.locator('#flow-ask-form textarea').fill('要不要也畫成流程圖？');
  const posted = page.waitForResponse(
    r => r.url().endsWith('/api/messages') && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: '送出' }).click();
  const res = await posted;
  expect(res.ok(), await res.text()).toBe(true);
  await expect(page.locator('#flow-ask-form')).toHaveCount(0);

  expect(await noHScroll(page)).toBe(true);

  // 二、英文深色（1280px）
  await page.evaluate(() => {
    localStorage.setItem('aigile-lang', 'en');
    localStorage.setItem('aigile-theme', 'dark');
  });
  await page.reload();
  await expect(flow).toBeVisible({ timeout: 10_000 });
  await expect(dMine.locator('[data-flow-badge]')).toHaveText('Choose one');
  await expect(dProxy.locator('[data-flow-turn]')).toContainText('(you can also handle this)');
  await expect(aiBox.locator('[data-flow-badge]')).toHaveText('AI working');
  await expect(shaBox.locator('[data-act="flow-report-sha"]')).toHaveText('Report version…');
  await expect(intakeBox.locator('[data-qa="confirm"]')).toHaveText('Confirm and lock');
  await expect(intakeBox.locator('[data-qa="fix"]')).toHaveText('Request changes…');
  expect(await noHScroll(page)).toBe(true);
});
