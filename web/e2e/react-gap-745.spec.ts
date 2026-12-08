import { expect } from '@playwright/test';
import { openApp, setup } from './board-helpers';
import { admin, react, test } from './server';

// PLAT-745：補回舊版有、React 漏做的六項（舊測試 card-number、invite-ttl、repo-read-key、drag-drop、member-search、myai-page）
test.skip(!react, 'React only');

test('舊卡號 C-101 顯示成現行卡號 MAIN-1，點了能開卡', async ({ page, server }) => {
  const { token } = await setup(server);
  const card = await server.post(
    '/api/cards',
    { requestId: 'c745', project: '預設專案', title: '舊卡號對照' },
    token,
  );
  expect(card.cardId).toBe('MAIN-1');
  expect(card.legacyId).toBe('C-101');
  await server.post(
    '/api/messages',
    { requestId: 'm745', project: '預設專案', text: '[通知] 舊寫法 C-101 還在訊息裡', recipientIds: [] },
    token,
  );
  await openApp(page, server, '/p/main/messages');
  const cap = page.locator('[data-cap="MAIN-1"]');
  await expect(cap).toBeVisible();
  await expect(page.locator('[data-cap="C-101"]')).toHaveCount(0);
  await cap.click();
  await expect(page.locator('body')).toContainText('舊卡號對照');
});

test('管理頁邀請期限有 15 分鐘，選了就照那個建', async ({ page, server }) => {
  await setup(server);
  await openApp(page, server, '/admin/invites');
  await page.locator('[data-pm-invite]').click();
  const opts = page.locator('.inv-ttl-opts label');
  await expect(opts).toHaveText(['15 分鐘', '1 小時', '24 小時（預設）', '7 天']);
  await opts.filter({ hasText: '15 分鐘' }).locator('input').check();
  const [req] = await Promise.all([
    page.waitForRequest(r => r.url().endsWith('/api/invites') && r.method() === 'POST'),
    page
      .locator('#inv-new input[name="name"], #inv-new input')
      .first()
      .fill('新同事')
      .then(() => page.locator('#inv-new [type="submit"], button[form="inv-new"]').first().click()),
  ]);
  expect(req.postDataJSON().ttl).toBe('15m');
});

test('程式庫讀取金鑰有「私有庫請填唯讀 Token、只存不顯示」說明', async ({ page, server }) => {
  await setup(server);
  await openApp(page, server, '/p/main/settings/repositories');
  await page.getByRole('button', { name: /加一個程式庫/ }).click();
  const note = page.locator('[data-repo-key-note]');
  await expect(note).toContainText('私有庫請在「讀取金鑰」填唯讀 Token（只存不顯示，可換、可清）');
  await expect(page.locator('input[name="readKey"]')).toHaveAttribute('type', 'password');
});

test('專案文件與知識庫可拖放上傳；拖到別處瀏覽器不會跳去開檔', async ({ page, server }) => {
  await setup(server);
  await openApp(page, server, '/p/main/files');
  // 拖檔到頁面其他地方：dragover／drop 都被攔下（不會跳去開那個檔案）
  const prevented = await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['x'], 'a.txt', { type: 'text/plain' }));
    const fire = (type: string) => {
      const e = new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true });
      document.body.dispatchEvent(e);
      return e.defaultPrevented;
    };
    return [fire('dragover'), fire('drop')];
  });
  expect(prevented).toEqual([true, true]);
  // 專案文件分頁：拖進來顯示提示，放開開出上傳視窗
  await page.getByRole('tab', { name: /專案文件/ }).click();
  const list = page.locator('#files-list');
  await expect(list).toBeVisible();
  const dt = await page.evaluateHandle(() => {
    const d = new DataTransfer();
    d.items.add(new File(['hello'], 'drop.txt', { type: 'text/plain' }));
    return d;
  });
  await list.dispatchEvent('dragover', { dataTransfer: dt });
  await expect(list).toHaveClass(/drop-over/);
  await expect(list).toHaveAttribute('data-drop-hint', /放開就上傳到「/);
  await list.dispatchEvent('drop', { dataTransfer: dt });
  await expect(list).not.toHaveClass(/drop-over/);
  await expect(page.locator('body')).toContainText('drop.txt');
  // 知識庫分頁：提示是「放開就上傳到知識庫」
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: /知識庫/ }).click();
  const kb = page.locator('#files-list');
  await kb.dispatchEvent('dragover', { dataTransfer: dt });
  await expect(kb).toHaveAttribute('data-drop-hint', '放開就上傳到知識庫');
});

test('@ 選人：最近 @ 過的排最前，最多 5 位', async ({ page, server }) => {
  const { token } = await setup(server);
  const names = ['甲甲', '乙乙', '丙丙', '丁丁', '戊戊', '己己'];
  const ids: string[] = [];
  for (const [i, name] of names.entries()) {
    const r = await server.post(
      '/api/join',
      {
        name,
        role: 'PG',
        username: `u745${i}`,
        password: 'password-456',
        passwordAgain: 'password-456',
      },
      token,
    );
    ids.push(r.participant.participantId);
    await fetch(`${server.url}/api/participants/${r.participant.participantId}/projects`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ projects: ['預設專案'] }),
    });
  }
  await page.addInitScript(
    v => localStorage.setItem('aigile-recent-at', v),
    JSON.stringify([ids[5], ids[3], ids[0], ids[1], ids[2], ids[4]]),
  );
  await openApp(page, server, '/p/main/messages');
  await page.locator('#input').fill('@');
  const list = page.locator('#mention-list, .mention-list').first();
  await expect(list).toBeVisible();
  await expect(list.locator('.mention-grp').first()).toHaveText('最近 @ 過');
  const labels = await list.locator('li[role="option"] b').allTextContents();
  const afterAll = labels.filter(l => names.includes(l));
  expect(afterAll.slice(0, 5)).toEqual(['己己', '丁丁', '甲甲', '乙乙', '丙丙']);
  // 戊戊是第 6 位，不在最近區、掉回人類區
  const groups = await list.locator('li.mention-grp:not(.mention-tip)').allTextContents();
  expect(groups.slice(0, 2)).toEqual(['最近 @ 過', '人類']);
});

test('雲端 AI 那一列顯示供應商和模型', async ({ page, server }) => {
  const { token } = await setup(server);
  void token;
  await page.route('**/api/my-ais', async route => {
    const res = await route.fetch();
    const body = await res.json();
    const items = (body.items ?? body).map((a: Record<string, unknown>) => ({
      ...a,
      cloud: { kindLabel: 'OpenAI', model: 'gpt-5', state: 'ok', today: { runs: 0, tokens: 0 }, runs: [] },
    }));
    await route.fulfill({ json: Array.isArray(body) ? items : { ...body, items } });
  });
  await openApp(page, server, '/my-ai');
  await expect(page.getByTestId('ai-cloud-model').first()).toHaveText('☁️ 雲端 · OpenAI · gpt-5');
  void admin;
});
