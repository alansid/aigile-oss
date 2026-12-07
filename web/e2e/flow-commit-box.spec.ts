// 卡片流程「提交」與要人同意框：直接顯示 SHA（可複製）、看程式比較連結（對到相符版本的 changeUploads）、
// 檔數＋／−行數、等同意時只保留「同意／退回」主按鈕（標完成／提問收進 ⋯）、換成白話提示、非同意人只看內容（只跑 React）
import { expect } from '@playwright/test';
import { react, test } from './server';
import { noHScroll, ok, tokenLogin } from './settings-helpers';

const SHA1 = '6d0d62b4aabbccddeeff00112233445566778899';
const SHA2 = '98de8114aabbccddeeff00112233445566778899';

test('flow-commit-box: 提交框直接看比較與 SHA、單組主按鈕、非同意人只看內容、看比較後點同意', async ({
  page,
  server,
}) => {
  test.skip(!react, '新版提交框只在 React 畫面');
  test.slow();

  const join = async (name: string, role: string) => {
    const j = (await ok(server, null, '/api/join', 'POST', { name, role })) as {
      token: string;
      participant: { participantId: string };
    };
    return { id: j.participant.participantId, token: j.token };
  };
  const lead = await join('劉昱志', 'PO');
  const viewer = await join('小美', 'QA');
  const project = (
    (await ok(server, lead.token, '/api/projects')) as {
      items: Array<{ id: string; slug?: string; name?: string }>;
    }
  ).items[0]!;
  const P = encodeURIComponent(project.id);
  const slug = encodeURIComponent(project.slug || project.id);
  await ok(server, lead.token, `/api/participants/${viewer.id}/projects`, 'PUT', { projects: [project.id] });

  const pg = (await ok(server, lead.token, '/api/my-ais', 'POST', {
    projects: [project.id],
    roleKey: 'PG',
    role: '程式開發',
    name: 'DevBot',
    duties: 'dev',
    style: 'dev',
    autonomy: 'dev',
    mustConfirm: 'dev',
    handoff: 'dev',
  })) as { participantId: string; token: string };

  const origin = 'https://github.com/example/demo';
  await ok(server, lead.token, `/api/projects/${P}/repo`, 'PUT', {
    items: [{ url: origin, branch: 'main', name: 'Demo', primary: true }],
  });
  await ok(server, lead.token, `/api/projects/${P}/review-settings`, 'PUT', {
    cards: 'off',
    diffUpload: true,
  });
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
        name: '開發流程',
        isDefault: true,
        cardTypes: [],
        emergency: false,
        steps: [
          {
            id: 'commit',
            name: '提交',
            action: 'commit',
            version: 2,
            scope: 'card',
            skipWhen: 'never',
            assignee: { kind: 'role', id: 'PG' },
            approval: { required: false, count: 1, allowAuthor: true, eligibleIds: [] },
            dependsOn: [],
            conditions: {
              before: [],
              pass: [
                {
                  id: 'c_check',
                  type: 'check',
                  items: [
                    { key: 'sha', label: '版本（SHA）', ref: 'sha' },
                    { key: 'diff', label: '程式比較', ref: 'diff' },
                  ],
                  onMissing: 'block',
                },
                {
                  id: 'c_approve',
                  type: 'approve',
                  who: [{ kind: 'person', id: lead.id }],
                  mode: 'any',
                  back: { to: 'prev', max: 3 },
                },
              ],
            },
          },
        ],
      },
    ],
  });

  const cardId = (
    (await ok(server, lead.token, '/api/cards', 'POST', {
      project: project.id,
      title: '提交框驗證卡片',
      type: '工作',
      ownerId: pg.participantId,
      status: '進行中',
      requestId: 'commit-box-card',
    })) as { cardId: string }
  ).cardId;

  // 先上傳目標 SHA1，再上傳較新的 SHA2，確認「看程式比較」會對到步驟實際版本 SHA1
  await ok(server, pg.token, `/api/cards/${cardId}/change-upload`, 'POST', {
    version: SHA1,
    note: '目標版本的程式比較',
    origins: [origin],
    files: [
      { origin, name: 'web/src/target.tsx', status: 'M', added: 220, removed: 40, lines: ['+target diff'] },
      {
        origin,
        name: 'web/src/target.test.ts',
        status: 'A',
        added: 120,
        removed: 18,
        lines: ['+target test'],
      },
    ],
    repositories: [{ origin, fingerprint: 'a'.repeat(64), base: null, sha: SHA1 }],
  });
  await ok(server, pg.token, `/api/cards/${cardId}/change-upload`, 'POST', {
    version: SHA2,
    note: '較晚的另一版比較',
    origins: [origin],
    files: [{ origin, name: 'other.js', status: 'M', added: 5, removed: 1, lines: ['+other'] }],
    repositories: [{ origin, fingerprint: 'b'.repeat(64), base: SHA1, sha: SHA2 }],
  });

  await ok(server, pg.token, `/api/cards/${cardId}/steps/commit/report`, 'POST', {
    conditionId: 'c_check',
    items: [{ key: 'sha', value: SHA1 }],
  });
  await ok(server, pg.token, `/api/cards/${cardId}/steps`, 'POST', { stepId: 'commit', status: 'done' });

  // 1. 非同意人只看得到內容，沒有按鈕
  await page.setViewportSize({ width: 1280, height: 850 });
  await tokenLogin(page, server, viewer.token, `/p/${slug}/work#card/${cardId}`);
  const viewerBox = page.locator('[data-flow-stepbox="commit"]');
  await expect(viewerBox).toBeVisible({ timeout: 10000 });
  await expect(viewerBox.locator('[data-flow-badge]')).toHaveText('等 劉昱志 同意');
  await expect(viewerBox.locator('[data-flow-sha]')).toHaveText(SHA1.slice(0, 7));
  await expect(viewerBox).toContainText('2 個檔案');
  await expect(viewerBox).toContainText('+340');
  await expect(viewerBox).toContainText('-58');
  await expect(viewerBox).toContainText('程式比較已過');
  await expect(viewerBox).not.toContainText('要人點頭');
  await expect(viewerBox).not.toContainText('等人處理');
  await expect(viewerBox.locator('[data-act="flow-v2-agree"]')).toHaveCount(0);
  await expect(viewerBox.locator('[data-act="flow-step-more"]')).toHaveCount(0);
  await expect(viewerBox.getByRole('button', { name: '標完成' })).toHaveCount(0);

  // 2. 同意人在中文淺色 1280 與英文介面檢查版面、⋯ 選單與實際操作：看比較 → 同意
  await tokenLogin(page, server, lead.token, `/p/${slug}/work#card/${cardId}`);
  const box = page.locator('[data-flow-stepbox="commit"]');
  await expect(box).toBeVisible({ timeout: 10000 });
  await expect(box.locator('[data-flow-badge]')).toHaveText('等你同意');
  await expect(box.locator('[data-flow-approve-hint]')).toContainText('等你同意：看過比較再按。');
  await expect(box.locator('[data-flow-approve-hint]')).toContainText('你還沒打開過程式比較。');
  await expect(box).not.toContainText('要人點頭');
  await expect(box).not.toContainText('等人處理');

  // 只有同意／退回一組主按鈕；標完成、提問收進 ⋯
  await expect(box.locator('[data-act="flow-v2-agree"]')).toBeVisible();
  await expect(box.locator('[data-act="flow-v2-reject"]')).toBeVisible();
  await expect(box.locator('button:visible', { hasText: /^標完成$/ })).toHaveCount(0);
  await expect(box.locator('button:visible', { hasText: /^提問$/ })).toHaveCount(0);
  await box.locator('[data-act="flow-step-more"]').click();
  await expect(page.locator('[data-act="flow-step-mark-done"]')).toBeVisible();
  await expect(page.locator('[data-act="flow-step-ask"]')).toBeVisible();
  await page.keyboard.press('Escape');

  // 點「看程式比較」應開到 SHA1 的比較內容，且關閉後淡提醒消失
  await box.locator('[data-act="flow-open-diff"]').click();
  const diffModal = page.getByTestId('review-changes-modal');
  await expect(diffModal).toBeVisible({ timeout: 10000 });
  await expect(diffModal).toContainText(SHA1.slice(0, 7));
  await expect(diffModal).toContainText('web/src/target.tsx');
  await expect(diffModal).not.toContainText('other.js');
  await page.locator('.modal').last().getByRole('button', { name: '關閉' }).last().click();
  await expect(diffModal).toHaveCount(0);
  await expect(box.locator('[data-flow-approve-hint]')).not.toContainText('你還沒打開過程式比較。');

  // 3. 手機 390：看程式比較依然看得到、不橫向捲動
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(box.locator('[data-act="flow-open-diff"]')).toBeVisible();
  await expect(box.locator('[data-act="flow-v2-agree"]')).toBeVisible();
  expect(await noHScroll(page)).toBe(true);

  // 4. 切英文深色介面確認文字與無漏翻
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.evaluate(() => {
    localStorage.setItem('aigile-lang', 'en');
  });
  await page.reload();
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await expect(box).toBeVisible({ timeout: 10000 });
  await expect(box.locator('[data-flow-badge]')).toHaveText('Waiting for you');
  await expect(box).toContainText('View code diff');
  await expect(box).toContainText('Diff check passed');
  await expect(box.locator('[data-flow-approve-hint]')).toContainText(
    'Waiting for you: look at the diff before pressing.',
  );

  // 切回中文並按「同意」→ 顯示已同意紀錄與比較仍可點開
  await page.evaluate(() => {
    localStorage.setItem('aigile-lang', 'zh');
  });
  await page.reload();
  await expect(box).toBeVisible({ timeout: 10000 });
  await box.locator('[data-act="flow-open-diff"]').click();
  await page.locator('.modal').last().getByRole('button', { name: '關閉' }).last().click();
  await box.locator('[data-act="flow-v2-agree"]').click();

  await expect(box.locator('[data-flow-badge]')).toContainText('劉昱志 已同意', { timeout: 10000 });
  await expect(box.locator('[data-flow-approved-foot]')).toContainText('比較仍可點開。');
  await expect(box.locator('[data-act="flow-open-diff"]')).toBeVisible();
});
