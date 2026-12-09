// PLAT-792：流程設定步驟「🔔 通知」區、流程圖鈴鐺、決策點與連線暫停／刪除提示、連線詳細同步與「到這一步」跳轉
import { expect } from '@playwright/test';
import { call, openApp, setup } from './board-helpers';
import { react, test } from './server';

const PROJECT = '預設專案';
const P = encodeURIComponent(PROJECT);

test('workflow step notifications: configure, bell on diagram, decision/paused/deleted hints, drawer sync', async ({
  page,
  server,
}) => {
  test.skip(!react, 'React 流程設定');
  await page.setViewportSize({ width: 1280, height: 900 });
  const s = await setup(server);

  // 建立兩條通知連線（一條運作中、一條暫停）與一條將被刪除的連線
  const c1 = (await call(server, s.token, `/api/projects/${P}/flow-ext/connections`, 'POST', {
    name: 'Discord 部署通知',
    kind: 'notify',
    url: 'https://discord.com/api/webhooks/123456789/abcdef123456',
    turnOn: true,
  })) as { created: string };
  const cPaused = (await call(server, s.token, `/api/projects/${P}/flow-ext/connections`, 'POST', {
    name: 'Slack 暫停頻道',
    kind: 'notify',
    url: 'https://hooks.slack.com/services/T000/B000/XXX',
  })) as { created: string };
  await call(
    server,
    s.token,
    `/api/projects/${P}/flow-ext/connections/${encodeURIComponent(cPaused.created)}`,
    'PUT',
    { enabled: false },
  );
  const cDeleted = (await call(server, s.token, `/api/projects/${P}/flow-ext/connections`, 'POST', {
    name: '舊的 Slack 頻道',
    kind: 'notify',
    url: 'https://hooks.slack.com/services/T111/B111/YYY',
  })) as { created: string };

  await call(server, s.token, `/api/projects/${P}/flow-v2`, 'PUT', { on: true });
  const wf = await call(server, s.token, `/api/projects/${P}/workflow`);
  const base = {
    version: 2,
    scope: 'card',
    completion: 'manual',
    skipWhen: 'never',
    conditions: { before: [], pass: [] },
    approval: { required: false, count: 1, allowAuthor: true, eligibleIds: [] },
  };
  await call(server, s.token, `/api/projects/${P}/workflow`, 'PUT', {
    mode: 'configured',
    baseRevision: wf.revision,
    repositories: [],
    flows: [
      {
        id: 'deploy-flow',
        name: '部屬流程',
        cardTypes: ['工作'],
        isDefault: true,
        emergency: false,
        steps: [
          {
            ...base,
            id: 'dec',
            name: '有畫面嗎？',
            kind: 'decision',
            action: 'custom',
            dependsOn: [],
            assignee: { kind: 'person', id: s.meId },
            decision: {
              who: [{ kind: 'person', id: s.meId }],
              options: [
                { id: 'yes', label: '有畫面' },
                { id: 'no', label: '沒有畫面', end: true },
              ],
            },
          },
          {
            ...base,
            id: 'npm',
            name: '發 npm',
            action: 'custom',
            scope: 'batch',
            dependsOn: ['dec'],
            via: { dec: ['yes'] },
            assignee: { kind: 'role', id: 'PG' },
            approval: { required: true, count: 1, allowAuthor: true, eligibleIds: [] },
          },
          {
            ...base,
            id: 'legacy',
            name: '舊步驟',
            action: 'custom',
            dependsOn: ['npm'],
            assignee: { kind: 'role', id: 'PG' },
            hooks: [
              { id: 'hk_p', ev: 'done', to: { kind: 'conn', id: cPaused.created } },
              { id: 'hk_d', ev: 'stuck', to: { kind: 'conn', id: cDeleted.created } },
            ],
          },
        ],
      },
    ],
  });
  // 刪除 cDeleted，模擬步驟還指著已刪連線
  await call(
    server,
    s.token,
    `/api/projects/${P}/flow-ext/connections/${encodeURIComponent(cDeleted.created)}`,
    'DELETE',
  );

  // 1. 進流程設定 → 開編輯器 → 點「發 npm」加兩條通知（Discord 做完；負責人 被退回＋卡住）
  await openApp(page, server, `/p/${P}/settings/workflow`, 'zh');
  await page.locator('[data-testid="workflow-edit-btn"]').click();
  await page.locator('[data-wf-node="npm"]').click();

  const notifySec = page.locator('[data-testid="workflow-step-notifications"]');
  await expect(notifySec).toBeVisible();
  await notifySec.locator('[data-testid="wf-notify-add"]').click();
  await notifySec.locator('[data-testid="wf-notify-pick"]').click();
  await page.locator(`[role="option"][data-value="conn:${c1.created}"]`).click();

  // 預設「做完」已亮起，並因「要人同意」出現同意後才送提示
  const discordRow = notifySec.locator(`[data-wf-notify-row="conn:${c1.created}"]`);
  await expect(discordRow.locator('[data-wf-notify-ev="done"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(notifySec.locator('[data-testid="wf-notify-approval-hint"]')).toBeVisible();

  // 流程圖上「發 npm」立刻出現 🔔
  await expect(page.locator('[data-wf-bell="npm"]')).toBeVisible();

  // 2. 切到決策點「有畫面嗎？」→ 加專案群組通知 → 看到「決定後」且「被退回」反灰停用
  await page.locator('[data-wf-node="dec"]').click();
  await notifySec.locator('[data-testid="wf-notify-add"]').click();
  await notifySec.locator('[data-testid="wf-notify-pick"]').click();
  await page.locator('[role="option"][data-value="group"]').click();
  const groupRow = notifySec.locator('[data-wf-notify-row="group"]');
  await expect(groupRow.locator('[data-wf-notify-ev="done"]')).toContainText('決定後');
  await expect(groupRow.locator('[data-wf-notify-ev="back"]')).toBeDisabled();
  await expect(notifySec.locator('[data-testid="wf-notify-decision-hint"]')).toBeVisible();

  // 3. 切到「舊步驟」→ 看到暫停連線黃字、已刪除連線紅字，且存檔不擋
  await page.locator('[data-wf-node="legacy"]').click();
  await expect(notifySec.locator('[data-wf-notify-paused]')).toBeVisible();
  await expect(notifySec.locator('[data-wf-notify-deleted]')).toBeVisible();

  // 儲存流程
  await page.locator('[data-testid="workflow-editor-save"]').click();
  await expect(page.locator('.modal')).toHaveCount(0);

  // 4. 到「連線與腳本」開「Discord 部署通知」抽屜 → 看到「部屬流程 › 發 npm 做完」與「到這一步 ›」，點了直接開回編輯器選中「發 npm」
  await page.goto(`${server.url}/p/${P}/settings/automation`);
  await page.getByText('Discord 部署通知').first().click();
  await page.locator('[data-fa-dtab="set"]').click();
  const drawer = page.locator('[data-fa-drawer]');
  await expect(drawer.locator('[data-fa-uses]')).toContainText('部屬流程 › 發 npm 做完');
  await drawer.locator('[data-fa-goto-step="npm"]').click();

  await expect(page.locator('[data-testid="workflow-step-panel"]')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('[data-wf-node="npm"]')).toHaveClass(/\bon\b/);
  await expect(page.locator('[data-wf-bell="npm"]')).toBeVisible();
});
