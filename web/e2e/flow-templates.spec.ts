// PLAT-662：新專案預設新版流程、範本改新版、舊版流程專案提示可以轉（WEB=react 與 WEB=public 共跑）
import { expect } from '@playwright/test';
import { react, test } from './server';
import { ok, tokenLogin } from './settings-helpers';

type Wf = {
  mode: string;
  flowV2?: boolean;
  revision: number;
  flows: Array<{ name: string; steps: Array<{ version?: number }> }>;
};

test('plat662: 建專案選流程、舊版專案提示轉成新版', async ({ page, server }) => {
  test.slow();
  const lead = (await ok(server, null, '/api/join', 'POST', { name: 'Lead', role: 'PO' })) as {
    token: string;
  };
  await page.setViewportSize({ width: 1280, height: 850 });

  // 1. 建專案精靈：預設勾開發流程（完整）＋部屬流程，建好就是新版
  await tokenLogin(page, server, lead.token, '/hub');
  await page.locator('.hub-side [data-hub-newproj]').click();
  const form = page.locator('#np-form');
  await expect(form.locator('[data-flow-templates]')).toBeVisible({ timeout: 10000 });
  // 圓鈕、勾選框和文字同一行靠左（沒有被全站輸入框樣式撐成一整排）
  for (const row of await form.locator('[data-flow-templates] label').all()) {
    const label = (await row.boundingBox())!;
    const box = (await row.locator('input').boundingBox())!;
    expect(box.width).toBeLessThan(30);
    expect(box.x - label.x).toBeLessThan(10);
    expect(label.height).toBeLessThan(40);
  }
  await expect(form.locator('[data-flow-templates]')).toContainText('另外加上');
  await form.locator('[name=name]').fill('New flow project');
  await form.locator('details.np-adv > summary').click();
  await form.locator('[name=slug], #np-slug').fill('new-flow');
  await page.locator('#np-form button[type=submit], button[form=np-form]').click();
  let id = '';
  await expect
    .poll(async () => {
      const list = (await ok(server, lead.token, '/api/projects')) as {
        items: Array<{ id: string; slug: string }>;
      };
      id = list.items.find(p => p.slug === 'new-flow')?.id ?? '';
      return id;
    })
    .not.toBe('');
  const wf = (await ok(server, lead.token, `/api/projects/${encodeURIComponent(id)}/workflow`)) as Wf;
  expect(wf.flowV2).toBe(true);
  expect(wf.mode).toBe('configured');
  expect(wf.flows.map(f => f.name)).toEqual(['開發流程（完整）', '部屬流程（平台＋開源）']);
  expect(wf.flows.every(f => f.steps.every(s => s.version === 2))).toBe(true);
  // 流程設定頁沒有「新版流程（試用）」開關
  await page.goto(`${server.url}/p/new-flow/settings/workflow`);
  await expect(page.locator('[data-workflow-summary]')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('body')).not.toContainText('新版流程（試用）');
  await expect(page.locator('[data-flow-v2]')).toHaveCount(0);
  await expect(page.locator('[data-flow-legacy-hint], [data-testid="flow-legacy-hint"]')).toHaveCount(0);

  // 2. 舊版流程的專案：提示可以轉，「先不要」收起；React 版按轉成新版就切過去
  const old = (await ok(server, lead.token, '/api/projects', 'POST', {
    name: 'Old flow project',
    slug: 'old-flow',
  })) as {
    id: string;
  };
  const P = encodeURIComponent(old.id);
  const base = {
    skipWhen: 'never',
    approval: { required: false, count: 1, allowAuthor: true, eligibleIds: [] },
  };
  await ok(server, lead.token, `/api/projects/${P}/workflow`, 'PUT', {
    mode: 'configured',
    baseRevision: 0,
    repositories: [],
    flows: [
      {
        id: 'old',
        name: 'Old',
        isDefault: true,
        emergency: false,
        cardTypes: [],
        steps: [
          {
            ...base,
            id: 'dev',
            name: '開發',
            action: 'develop',
            assignee: { kind: 'role', id: 'PG' },
            completion: 'manual',
            dependsOn: [],
          },
        ],
      },
    ],
  });
  await page.goto(`${server.url}/p/old-flow/settings/workflow`);
  const hint = page.locator('[data-flow-legacy-hint], [data-testid="flow-legacy-hint"]');
  // 舊畫面的提示在流程編輯視窗裡；新畫面在流程頁上方
  if (!react) await page.locator('[data-settings-edit-workflow]').first().click();
  await expect(hint).toBeVisible({ timeout: 10000 });
  await expect(page.locator('body')).not.toContainText('新版流程（試用）');
  await page.locator('[data-flow-hint-later]').click();
  await expect(hint).toHaveCount(0);
  if (react) {
    await page.evaluate(key => localStorage.removeItem(key), `flow-legacy-hint:${old.id}`);
    await page.reload();
    await expect(hint).toBeVisible({ timeout: 10000 });
    await page.locator('[data-flow-convert]').click();
    await page.locator('.confirm-root [data-ok]').click();
    await expect
      .poll(async () => ((await ok(server, lead.token, `/api/projects/${P}/workflow`)) as Wf).flowV2)
      .toBe(true);
    const after = (await ok(server, lead.token, `/api/projects/${P}/workflow`)) as Wf;
    expect(after.flows[0]!.name).toBe('Old');
    expect(after.flows[0]!.steps.every(s => s.version === 2)).toBe(true);
  }
});
