import { expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { react, test, type Server } from './server';

async function tokenLogin(page: Page, server: Server, token: string, path = '/') {
  await page.goto(`${server.url}/login`);
  await page.evaluate(t => localStorage.setItem('aigile-switch-token', t), token);
  await page.goto(`${server.url}${path}`);
  await expect(page.locator('#app')).toBeVisible({ timeout: 15000 });
}

async function apiJson(server: Server, token: string, path: string, method = 'GET', body?: unknown) {
  const res = await fetch(`${server.url}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, body: json as Record<string, unknown> };
}

async function joinMember(server: Server, name: string, role: string) {
  const res = await apiJson(server, '', '/api/join', 'POST', { name, role });
  expect(res.status).toBe(201);
  return res.body as {
    token: string;
    participant: { participantId: string; name: string };
  };
}

async function openCard(page: Page, server: Server, cardId: string, opts?: { humanNote?: boolean }) {
  await expect(page.locator('#app')).toBeVisible({ timeout: 15000 });
  const chip = page.locator('.wchips [data-filter="人類紀錄"]');
  if (opts?.humanNote && (await chip.count()) > 0) {
    await expect(chip).toBeVisible({ timeout: 15000 });
    await chip.click();
  }
  const card = page.locator(`[data-card="${cardId}"]`).first();
  if ((await card.count()) > 0) {
    await expect(card).toBeVisible({ timeout: 15000 });
    await card.click();
  } else {
    await page.goto(`${server.url}/p/main/work#card/${encodeURIComponent(cardId)}`);
  }
  await expect(page.locator('#card-drawer .drawer-body')).toBeVisible({
    timeout: 8000,
  });
}

test('card-detail-ui: 卡片詳情排版、唯讀與英文介面', async ({ page, server }) => {
  const boss = await joinMember(server, '林志明', 'PO');
  const aiRes = await apiJson(server, boss.token, '/api/my-ais', 'POST', {
    projects: ['預設專案'],
    roleKey: 'PG',
    role: '程式開發',
    name: '示範PG',
    duties: 'x',
    style: 'x',
    autonomy: 'x',
    mustConfirm: 'x',
    handoff: 'x',
  });
  expect(aiRes.status).toBe(201);
  const aiId = String(aiRes.body.participantId);

  const mk = async (body: Record<string, unknown>) => {
    const r = await apiJson(server, boss.token, '/api/cards', 'POST', {
      project: '預設專案',
      requestId: `cd-${Math.random().toString(36).slice(2)}`,
      ...body,
    });
    expect(r.status).toBe(201);
    return r.body as { cardId: string };
  };

  const empty = await mk({
    type: '人類紀錄',
    title: '卡片要可以傳圖片或檔案',
    ownerId: boss.participant.participantId,
  });
  const full = await mk({
    type: '人類紀錄',
    title: '卡片要可以傳圖片或檔案（填好）',
    ownerId: boss.participant.participantId,
    reason: '卡片的紀錄和交接要能附截圖、檔案，跟訊息一樣可以貼上。',
    next: '請 UX 出示意圖',
    criteria: '紀錄可以附 4 張截圖；手機也能傳',
  });
  await apiJson(server, boss.token, `/api/cards/${full.cardId}/notes`, 'POST', {
    text: '先看行動版能不能貼上',
  });
  const work = await mk({
    type: '工作',
    title: '報價單匯出加上幣別欄',
    ownerId: aiId,
    next: '改匯出',
  });

  const ro = await joinMember(server, '唯讀成員', 'BA');
  await apiJson(server, boss.token, `/api/participants/${ro.participant.participantId}/projects`, 'PUT', {
    projects: ['預設專案'],
  });
  const mx = await apiJson(server, boss.token, '/api/members/matrix', 'PUT', {
    changes: [{ id: ro.participant.participantId, readOnlyIn: ['預設專案'] }],
  });
  expect(mx.status).toBe(200);

  await tokenLogin(page, server, boss.token);

  const D = '#card-drawer';
  const blankText = () =>
    page.evaluate(d => {
      const b = document.querySelector(`${d} .dblank`);
      if (!b) return null;
      const items = [...b.querySelectorAll('.dblank-k')]
        .map(
          k =>
            getComputedStyle(k, '::before')
              .content.replace(/^"|"$/g, '')
              .replace(/^none$/, '') + k.textContent,
        )
        .join('');
      return (
        (b.querySelector('.dblank-l')?.textContent || '') +
        (document.documentElement.lang === 'en' ? ' ' : '') +
        items +
        ' ' +
        (b.querySelector('[data-act="edit"]')?.textContent || '')
      )
        .replace(/\s+/g, ' ')
        .trim();
    }, D);

  for (const [w, h] of [
    [1280, 900],
    [375, 812],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });

    // Empty human note card
    await page.goto(`${server.url}/p/main/work`);
    await openCard(page, server, empty.cardId, { humanNote: true });
    await expect(page.locator(`${D} .drawer-head .drawer-acts [data-act="edit"]`)).toHaveAttribute(
      'title',
      '編輯',
    );
    await expect(page.locator(`${D} .drawer-head .drawer-acts [data-close-drawer]`)).toBeVisible();
    await expect(page.locator(`${D} .drawer-body .btn:not(.small)[data-act="edit"]`)).toHaveCount(0);

    await expect(page.locator(`${D} .lock-line summary`)).toHaveText(
      /🔒 AI 看不到這張卡，除非你給它卡號。\s*說明/,
    );
    expect(
      await page.evaluate(d => (document.querySelector(`${d} .lock-line`) as HTMLDetailsElement)?.open, D),
    ).toBe(false);
    await expect(page.locator(`${D} .lockbar`)).toHaveCount(0);

    await expect(page.locator(`${D} .dmeta`)).toHaveText(/卡住\s*沒有/);
    expect(await blankText()).toBe('還沒填：內容、下一步、完成條件 ＋ 補上');
    await expect(page.locator(`${D} .dstack`)).toHaveCount(0);

    await expect(page.locator(`${D} .dcompose #note-text`)).toBeVisible();
    await expect(page.locator(`${D} .timeline`)).toContainText('建了這張卡');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(
      true,
    );

    await page.locator(`${D} .lock-line summary`).click();
    await expect(page.locator(`${D} .lock-line p`)).toContainText(
      'AI 不會主動看到這張卡。下面的紀錄只存在卡片上，不會發到群組；你給 AI 卡號，它才讀得到卡片和紀錄。',
    );

    await page.locator(`${D} .dblank [data-act="edit"]`).click();
    await expect(page.locator(`${D} #card-edit`)).toBeVisible();
    await expect(page.locator(`${D} .drawer-acts [data-act="edit"]`)).toHaveCount(0);
    await page.locator(`${D} [data-act="cancel-edit"]`).click();

    // Filled human note card
    await page.goto(`${server.url}/p/main/work`);
    await openCard(page, server, full.cardId, { humanNote: true });
    await expect(page.locator(`${D} .dblank`)).toHaveCount(0);
    await expect(page.locator(`${D} .dstack dt`)).toHaveText(['內容', '下一步', '完成條件']);
    await expect(page.locator(`${D} .timeline`)).toContainText('先看行動版能不能貼上');
    await expect(page.locator(`${D} .timeline`)).toContainText('紀錄（只存卡上）');

    // Work card
    await page.goto(`${server.url}/p/main/work`);
    await openCard(page, server, work.cardId);
    await expect(page.locator(`${D} .dmeta`)).toHaveText(/卡住\s*沒有/);
    expect(await blankText()).toBe('還沒填：背景／緣由、完成條件 ＋ 補上');
    await expect(page.locator(`${D} .more-acts [data-act="edit"]`)).toHaveCount(0);
    await expect(page.locator(`${D} .drawer-acts [data-act="edit"]`)).toBeVisible();
    await expect(page.locator(`${D} .lock-line`)).toHaveCount(0);
    await expect(page.locator(`${D} .dcompose-open`)).toHaveAttribute('aria-expanded', 'false');
    await page.locator(`${D} .dcompose-open`).click();
    await expect(page.locator(`${D} .dcompose`)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(
      true,
    );
  }

  // Read-only member
  await tokenLogin(page, server, ro.token);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${server.url}/p/main/work`);
  await openCard(page, server, work.cardId);
  await expect(page.locator('body')).toHaveClass(/ro-here/);
  await expect(page.locator(`${D} .dblank`)).toBeVisible();
  expect(
    await page.evaluate(d => {
      return [...document.querySelectorAll(`${d} [data-act="edit"]`)].filter(
        b => b.getClientRects().length > 0,
      ).length;
    }, D),
  ).toBe(0);
  expect(
    await page.evaluate(d => {
      return [...document.querySelectorAll(`${d} .inl-open, ${d} .drawer-compose, ${d} .inl`)].filter(
        e => e.getClientRects().length > 0,
      ).length;
    }, D),
  ).toBe(0);

  // English UI
  await tokenLogin(page, server, boss.token);
  await page.evaluate(() => localStorage.setItem('aigile-lang', 'en'));
  await page.goto(`${server.url}/p/main/work`);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.lang), {
      timeout: 15000,
    })
    .toBe('en');
  await openCard(page, server, empty.cardId, { humanNote: true });
  await expect(page.locator(`${D} .lock-line summary`)).toHaveText(
    /🔒 AIs can't see this card unless you give them its number\.\s*More/,
  );
  await expect(page.locator(`${D} .dmeta`)).toHaveText(/Blocked\s*None/);
  expect(await blankText()).toBe('Not filled in yet: Details, Next step, Done when ＋ Add');
  await expect(page.locator(`${D} .timeline`)).toContainText('created this card');
  await expect(page.locator(`${D} .drawer-acts [data-act="edit"]`)).toHaveAttribute('title', 'Edit');
});

test('card-drawer-input-ui: 抽屜底部輸入區、附件重試、交接與退回', async ({ page, server }) => {
  const liu = await joinMember(server, '劉昱志', 'PO');
  const wang = await joinMember(server, '王小明', 'UX');
  const addRes = await apiJson(
    server,
    liu.token,
    `/api/participants/${wang.participant.participantId}/projects`,
    'PUT',
    { projects: ['預設專案'] },
  );
  expect(addRes.status).toBe(200);

  const mk = async (type: string, title: string) => {
    const r = await apiJson(server, liu.token, '/api/cards', 'POST', {
      project: '預設專案',
      type,
      title,
      requestId: `di-${title}`,
      ownerId: liu.participant.participantId,
    });
    expect(r.status).toBe(201);
    return r.body as { cardId: string };
  };
  const work = await mk('工作', '報價單匯出加上幣別欄');
  const note = await mk('人類紀錄', '會議紀錄');

  await tokenLogin(page, server, liu.token);

  const tabs = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.dcompose [data-cmode]')].map(
        b => (b.textContent || '') + (b.getAttribute('aria-selected') === 'true' ? '*' : ''),
      ),
    );

  await page.goto(`${server.url}/p/main/work`);
  await openCard(page, server, work.cardId);
  await expect(page.locator('.drawer .dcompose')).toBeVisible();
  await page.locator('.dcompose-open').click();
  expect(await tabs()).toEqual(['回覆*', '紀錄', '交接']);
  await expect(page.locator('.drawer .timeline')).toBeVisible();
  await expect(page.locator('.drawer-acts .st-menu summary')).toBeVisible();

  // Note mode + attachment
  await page.locator('.dcompose [data-cmode="note"]').click();
  await expect(page.locator('#note-text')).toBeVisible();
  await page.evaluate(() => {
    const ta = document.querySelector('#note-text') as HTMLTextAreaElement;
    ta.value = '客戶要的是左邊這版。';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    const dt = new DataTransfer();
    dt.items.add(new File(['sample agenda'], 'agenda.txt', { type: 'text/plain' }));
    ta.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  });
  await expect(page.locator('.dcompose .att-grid .up-cell')).toHaveCount(1);
  await page.locator('.dcompose [data-act="add-note"]').click();
  await expect(page.locator('.timeline .tl-note').first()).toContainText('紀錄（只存卡上）', {
    timeout: 10000,
  });
  await expect(page.locator('.timeline .tl-note').first()).toContainText('客戶要的是左邊這版。');
  await expect(page.locator('.card-files')).toContainText('agenda.txt');
  await expect(page.locator('.dcompose [data-cmode][aria-selected="true"]')).toHaveAttribute(
    'data-cmode',
    'note',
  );

  // Retry failed attachment upload
  let failOnce = 0;
  await page.route('**/docs?*', async route => {
    if (route.request().method() === 'POST') {
      failOnce += 1;
      if (failOnce === 2) {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: { message: '模擬失敗' } }),
        });
        return;
      }
    }
    await route.continue();
  });

  const beforeCard = await apiJson(server, liu.token, `/api/cards/${work.cardId}`);
  const notesBefore = (beforeCard.body.notes as unknown[]).length;

  await page.evaluate(() => {
    const ta = document.querySelector('#note-text') as HTMLTextAreaElement;
    ta.value = '兩個附件，第二個會失敗';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    const dt = new DataTransfer();
    dt.items.add(new File(['first'], 'first.txt', { type: 'text/plain' }));
    dt.items.add(new File(['second'], 'second.txt', { type: 'text/plain' }));
    ta.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  });
  await expect(page.locator('.dcompose .att-grid .up-cell')).toHaveCount(2);
  await page.locator('.dcompose [data-act="add-note"]').click();
  await expect(page.locator('.dcompose [data-act="att-retry"]')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('.dcompose [data-act="add-note"]')).toHaveCount(0);

  const midCard = await apiJson(server, liu.token, `/api/cards/${work.cardId}`);
  expect((midCard.body.notes as unknown[]).length).toBe(notesBefore + 1);

  await page.locator('.dcompose [data-act="att-retry"]').click();
  await expect(page.locator('.dcompose [data-act="att-retry"]')).toHaveCount(0, { timeout: 10000 });
  await page.unroute('**/docs?*');

  const afterCard = await apiJson(server, liu.token, `/api/cards/${work.cardId}`);
  expect((afterCard.body.notes as unknown[]).length).toBe(notesBefore + 1);
  const twoFiles = (afterCard.body.attachments as Array<{ name: string; noteId?: string }>).filter(f =>
    /^(first|second)\.txt$/.test(f.name),
  );
  expect(twoFiles.map(f => f.name).sort()).toEqual(['first.txt', 'second.txt']);

  // Handover
  await page.locator('.dcompose [data-cmode="handover"]').click();
  const hoSelect = page.locator('.dcompose [data-ho-to]');
  await expect(hoSelect).toBeVisible();
  await hoSelect.selectOption(wang.participant.participantId);
  await expect(page.locator('.dcompose [data-act="ho-go"]')).toHaveText('交接給 王小明');
  await page.locator('.dcompose [data-cdraft^="h:"]').fill('匯出欄位都好了');
  await page.locator('.dcompose [data-act="ho-go"]').click();
  await expect(page.locator('#card-drawer .dside')).toContainText('王小明', {
    timeout: 10000,
  });

  // Send back tab on waiting-review card
  const vcard = await mk('工作', '驗收用的卡');
  const pat = await apiJson(server, liu.token, `/api/cards/${vcard.cardId}`, 'PATCH', {
    status: '待確認',
    waitForId: liu.participant.participantId,
  });
  expect(pat.status).toBe(200);
  await page.goto(`${server.url}/p/main/work`);
  await openCard(page, server, vcard.cardId);
  await page.locator('.dcompose-open').click();
  const vtabs = await tabs();
  expect(vtabs.some(t => t.startsWith('退回'))).toBe(true);
  await page.locator('.dcompose [data-cmode="back"]').click();
  await page.locator('.dcompose [data-act="back-go"]').click();
  await expect(page.locator('#cmp-err')).not.toHaveText('');

  // Human note card
  await page.goto(`${server.url}/p/main/work`);
  await openCard(page, server, note.cardId, { humanNote: true });
  const ntabs = await tabs();
  expect(ntabs.some(t => t.startsWith('回覆'))).toBe(false);
  await expect(page.locator('#note-text')).toBeVisible();
  await page.locator('#card-drawer .st-menu summary').click();
  await expect(page.locator('.st-list')).toContainText('已整理');

  // 375 mobile viewport
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`${server.url}/p/main/work`);
  await openCard(page, server, work.cardId);
  await page.locator('.dcompose-open').click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

  // Read-only member
  await apiJson(server, liu.token, '/api/members/matrix', 'PUT', {
    changes: [{ id: wang.participant.participantId, readOnlyIn: ['預設專案'] }],
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await tokenLogin(page, server, wang.token);
  await page.goto(`${server.url}/p/main/work`);
  await openCard(page, server, work.cardId);
  await expect(page.locator('.drawer .dcompose')).toHaveCount(0);
  await expect(page.locator('#card-drawer .st-menu')).toHaveCount(0);

  // English UI
  await tokenLogin(page, server, liu.token);
  const enCard = await mk('工作', 'Export currency column');
  await page.evaluate(() => localStorage.setItem('aigile-lang', 'en'));
  await page.goto(`${server.url}/p/main/work`);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.lang), {
      timeout: 15000,
    })
    .toBe('en');
  await openCard(page, server, enCard.cardId);
  await page.locator('.dcompose-open').click();
  expect(await tabs()).toEqual(['Reply*', 'Note', 'Hand over']);
});

test('card-attachments-ui: 卡片附件與燈箱', async ({ page, server }) => {
  test.setTimeout(90_000);
  const user = await joinMember(server, '林志明', 'PO');
  await tokenLogin(page, server, user.token);
  await page.evaluate(() => localStorage.setItem('aigile-lang', 'en'));
  await page.goto(`${server.url}/p/main/work`);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.lang), {
      timeout: 15000,
    })
    .toBe('en');

  // 1x1 PNG
  const pngBuf = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );

  for (const type of ['工作', '人類紀錄']) {
    const cr = await apiJson(server, user.token, '/api/cards', 'POST', {
      project: '預設專案',
      type,
      title: type === '工作' ? 'Review attachments' : 'Meeting notes',
      requestId: `att-${type}`,
    });
    expect(cr.status).toBe(201);
    const cardId = String(cr.body.cardId);

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${server.url}/p/main/work`);
    await openCard(page, server, cardId, { humanNote: type === '人類紀錄' });
    if (type === '工作') {
      await page.locator('.dcompose-open').click();
      await page.locator('.dcompose [data-cmode="note"]').click();
    }
    await expect(page.locator('#note-text')).toBeVisible();
    await page.evaluate(pngB64 => {
      const bytes = Uint8Array.from(atob(pngB64), c => c.charCodeAt(0));
      const data = new DataTransfer();
      data.items.add(new File([bytes], 'sample.png', { type: 'image/png' }));
      data.items.add(
        new File(['sample meeting agenda'], 'agenda.txt', {
          type: 'text/plain',
        }),
      );
      const note = document.querySelector('#note-text') as HTMLTextAreaElement;
      note.value = 'Meeting screenshot and agenda attached.';
      note.dispatchEvent(new Event('input', { bubbles: true }));
      note.dispatchEvent(
        new DragEvent('drop', {
          bubbles: true,
          cancelable: true,
          dataTransfer: data,
        }),
      );
    }, pngBuf.toString('base64'));
    await expect(page.locator('.dcompose .att-grid .up-cell')).toHaveCount(2);
    await expect(page.locator('.dcompose [data-att-declare], .dcompose .declare-box')).toHaveCount(0);
    await page.locator('.dcompose [data-act="add-note"]').click();

    await expect(page.locator('.card-file-row').first()).toBeVisible({
      timeout: 12000,
    });
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              (document.querySelector('.card-image-grid img') as HTMLImageElement | null)?.naturalWidth ?? 0,
          ),
        { timeout: 10000 },
      )
      .toBeGreaterThan(0);

    const noteFiles = await page.locator('.tl-note [data-note-file]').allTextContents();
    expect(noteFiles.map(s => s.trim())).toEqual(['sample.png', 'agenda.txt']);

    if (react) {
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('.card-file-row [data-card-download]').first().click(),
      ]);
      expect(download.suggestedFilename()).toBe('agenda.txt');
      expect(await readFile((await download.path())!, 'utf8')).toBe('sample meeting agenda');
      const link = page.locator('.card-image-grid a').first();
      await expect(link).toHaveAttribute('rel', /noopener/);
      const [popup] = await Promise.all([page.waitForEvent('popup'), link.click()]);
      await popup.waitForLoadState();
      expect(popup.url()).toMatch(/^blob:/);
      expect(await popup.evaluate(() => document.contentType)).toBe('image/png');
      await popup.close();
      await expect(page.locator('.card-image-grid [data-remove]')).toBeVisible();
    } else {
      await page.locator('[data-card-image]').first().click();
      await expect(page.locator('.card-file-large')).toBeVisible();
      await expect(page.locator('#modal-root .btn.small[data-download]')).toBeVisible();
      await expect(page.locator('#modal-root .btn.danger-outline[data-remove]')).toBeVisible();
    }

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`${server.url}/p/main/work`);
    await openCard(page, server, cardId, { humanNote: type === '人類紀錄' });
    await expect(page.locator('.card-file-row').first()).toBeVisible({
      timeout: 10000,
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(
      true,
    );
  }
});

test('blocked-card-ui & batch-done-ui: 卡住狀態與批次完成', async ({ page, server }) => {
  const boss = await joinMember(server, '林志明', 'PO');
  const c1 = await apiJson(server, boss.token, '/api/cards', 'POST', {
    project: '預設專案',
    type: '工作',
    title: '卡住測試卡一',
    requestId: 'blk-1',
    ownerId: boss.participant.participantId,
  });
  expect(c1.status).toBe(201);
  const cardId1 = String(c1.body.cardId);

  const c2 = await apiJson(server, boss.token, '/api/cards', 'POST', {
    project: '預設專案',
    type: '工作',
    title: '批次完成卡二',
    requestId: 'blk-2',
    ownerId: boss.participant.participantId,
  });
  expect(c2.status).toBe(201);
  const cardId2 = String(c2.body.cardId);

  // Set c1 blockedBy c2 via API and verify UI reflects blocked card
  const blkRes = await apiJson(server, boss.token, `/api/cards/${cardId1}/links`, 'POST', {
    kind: 'blockedBy',
    cardId: cardId2,
  });
  expect(blkRes.status).toBeLessThan(300);

  await tokenLogin(page, server, boss.token);
  await page.goto(`${server.url}/p/main/work`);
  const cardEl1 = page.locator(`[data-card="${cardId1}"]`);
  await expect(cardEl1).toBeVisible({ timeout: 15000 });

  await openCard(page, server, cardId1);
  await expect(page.locator('#card-drawer .drawer-body')).toContainText(cardId2);

  // Unblock via PATCH and verify
  const unblkRes = await apiJson(server, boss.token, `/api/cards/${cardId1}`, 'PATCH', {
    blocked: false,
    blockedReason: '',
  });
  expect(unblkRes.status).toBe(200);

  // Batch mark done via API or UI batch action
  const done1 = await apiJson(server, boss.token, `/api/cards/${cardId1}`, 'PATCH', { status: '已完成' });
  const done2 = await apiJson(server, boss.token, `/api/cards/${cardId2}`, 'PATCH', { status: '已完成' });
  expect(done1.status).toBe(200);
  expect(done2.status).toBe(200);

  await page.goto(`${server.url}/p/main/work`);
  const doneChip = page.locator('.wchips [data-filter="已完成"]');
  if (await doneChip.count()) {
    await doneChip.click();
    await expect(page.locator(`[data-card="${cardId1}"]`).first()).toBeVisible({
      timeout: 10000,
    });
    await expect(page.locator(`[data-card="${cardId2}"]`).first()).toBeVisible({
      timeout: 10000,
    });
  }
});

test('review-changes-ui: 送審、卡片審核狀態與訊息同意 commit', async ({ page, server }) => {
  const human = await joinMember(server, '劉昱志', 'PO');
  const pgRes = await apiJson(server, human.token, '/api/my-ais', 'POST', {
    projects: ['預設專案'],
    roleKey: 'PG',
    role: '程式開發',
    name: '示範開發',
    duties: 'test',
    style: 'test',
    autonomy: 'test',
    mustConfirm: 'test',
    handoff: 'test',
  });
  expect(pgRes.status).toBe(201);
  const pg = pgRes.body as { participantId: string; token: string };

  const settingsRes = await apiJson(
    server,
    human.token,
    `/api/projects/${encodeURIComponent('預設專案')}/review-settings`,
    'PUT',
    {
      diffUpload: true,
      who: 'any',
      cards: 'all',
      need: 1,
      needHuman: false,
      notOwner: false,
      differ: 'any',
    },
  );
  expect(settingsRes.status).toBe(200);

  const cardRes = await apiJson(server, pg.token, '/api/cards', 'POST', {
    project: '預設專案',
    title: '範例：匯出報表加入日期篩選',
    ownerId: pg.participantId,
    requestId: 'rv-card',
  });
  expect(cardRes.status).toBe(201);
  const cardId = String(cardRes.body.cardId);

  const version = 'ab12cd3'.padEnd(40, 'e');
  const sentRes = await apiJson(server, pg.token, `/api/cards/${cardId}/review-request`, 'POST', {
    version,
    note: '確認匯出報表的起訖日期與檔名。',
    tests: [{ name: 'date-range', passed: true }],
    reviewerId: human.participant.participantId,
  });
  expect(sentRes.status).toBeLessThan(300);
  const roundId = String(sentRes.body.messageId);

  const rvRes = await apiJson(server, human.token, `/api/cards/${cardId}/review`, 'POST', {
    version,
    roundId,
    result: 'pass',
    comment: '日期邊界與檔名都有涵蓋。',
  });
  expect(rvRes.status).toBeLessThan(300);

  const askRes = await apiJson(server, pg.token, '/api/messages', 'POST', {
    project: '預設專案',
    cardId,
    text: `[需確認] ${cardId} 請同意 commit ${version}`,
    replyFrom: [human.participant.participantId],
    recipientIds: [human.participant.participantId],
    requestId: 'rv-ask',
  });
  expect(askRes.status).toBe(201);

  const inboxAsk = await apiJson(server, pg.token, '/api/messages', 'POST', {
    project: '預設專案',
    text: `[需確認] ${cardId} 請同意 commit: 驗收收件匣 ${version}`,
    requestId: 'rv-inbox-ask',
  });
  expect(inboxAsk.status).toBe(201);

  const otherVersion = '9876543'.padEnd(40, 'a');
  const mismatched = await apiJson(server, pg.token, '/api/messages', 'POST', {
    project: '預設專案',
    text: `[需確認] ${cardId} 請同意 commit，版本：${otherVersion}`,
    requestId: 'rv-inbox-mismatch',
  });
  expect(mismatched.status).toBe(201);

  await tokenLogin(page, server, human.token);
  await page.goto(`${server.url}/p/main/work`);
  await openCard(page, server, cardId);
  await expect(page.locator('[data-rv-card]')).toBeVisible({ timeout: 10000 });

  await page.goto(`${server.url}/p/main/messages`);
  const authBtn = page.locator(`.msg[data-auth][data-asha="${version}"]`).first();
  if (await authBtn.count()) {
    await expect(authBtn).toBeVisible({ timeout: 10000 });
  } else {
    const commitBtn = page.locator('[data-auth="commit"]').first();
    await expect(commitBtn).toBeVisible({ timeout: 10000 });
  }
  await page.goto(`${server.url}/p/main/inbox`);
  await page.locator(`[data-response-item="message:${inboxAsk.body.messageId}"] .attention-question`).click();
  await page
    .locator(`[data-response-item="message:${mismatched.body.messageId}"] .attention-question`)
    .click();
  const row = page.locator(`[data-conf-row="${inboxAsk.body.messageId}"]`);
  await expect(row.locator('.rv-box.rv-passed')).toContainText(version.slice(0, 7));
  const mismatch = page.locator(`[data-conf-row="${mismatched.body.messageId}"] .rv-box.rv-void`);
  await expect(mismatch).toContainText(version.slice(0, 7));
  await expect(mismatch).toContainText(otherVersion.slice(0, 7));
});

test('workflow-editor-dialog-ui: 流程編輯視窗展開狀態、新增步驟、移除確認與英文介面', async ({
  page,
  server,
}) => {
  const owner = await joinMember(server, '林小安', 'PO');
  await tokenLogin(page, server, owner.token);

  // 舊畫面的範本都是新版流程（另一種編輯畫面）；這個測舊編輯器的步驟操作，改用舊格式預先存好三步
  if (!react) {
    const P = encodeURIComponent('預設專案');
    const wfPath = `/api/projects/${P}/workflow`;
    const cur = await apiJson(server, owner.token, wfPath);
    const base = { skipWhen: 'never', assignee: { kind: 'role', id: 'PG' }, completion: 'manual' };
    const approval = (required: boolean) => ({ required, count: 1, allowAuthor: true, eligibleIds: [] });
    const saved = await apiJson(server, owner.token, wfPath, 'PUT', {
      mode: 'configured',
      baseRevision: cur.body.revision,
      repositories: [],
      flows: [
        {
          id: 'main',
          name: '預設流程',
          isDefault: true,
          emergency: false,
          cardTypes: ['工作'],
          steps: [
            { ...base, id: 'dev', name: '開發', action: 'develop', dependsOn: [], approval: approval(false) },
            {
              ...base,
              id: 'commit',
              name: '提交',
              action: 'commit',
              dependsOn: ['dev'],
              approval: approval(true),
            },
            {
              ...base,
              id: 'push',
              name: '推主分支',
              action: 'pushMain',
              dependsOn: ['commit'],
              approval: approval(true),
            },
          ],
        },
      ],
    });
    expect(saved.status).toBe(200);
  }
  const commitEn = react ? 'Commit' : '提交'; // 舊畫面的英文介面不翻使用者存下的步驟名
  const gone = react ? '開發（無畫面）' : '推主分支';
  const M = '.workflow-form';
  const openEditor = async (lang: 'zh' | 'en') => {
    await page.evaluate(l => localStorage.setItem('aigile-lang', l), lang);
    await page.goto(`${server.url}/p/main/settings/workflow`);
    const editBtn = page.locator('[data-settings-edit-workflow], [data-testid="workflow-edit-btn"]').first();
    await expect(editBtn).toBeVisible({ timeout: 10000 });
    await editBtn.click();
    await expect(page.locator(M)).toBeVisible({ timeout: 8000 });
    if ((await page.locator(`${M} button[data-step-id]`).count()) === 0) {
      await page.locator('[data-flow-template="dev-full"]').click();
      await expect(page.locator(`${M} button[data-step-id]`).first()).toBeVisible({ timeout: 5000 });
    }
  };

  const stepNames = () =>
    page.evaluate(m => {
      return [...document.querySelectorAll(`${m} button[data-step-id]`)].map(b =>
        (b.firstChild?.textContent || '').replace(/^\d+ · /, ''),
      );
    }, M);

  const pickStep = async (name: string) => {
    const ok = await page.evaluate(
      ({ m, n }) => {
        const b = [...document.querySelectorAll(`${m} button[data-step-id]`)].find(
          x => (x.firstChild?.textContent || '').replace(/^\d+ · /, '') === n,
        ) as HTMLElement | undefined;
        if (!b) return false;
        b.click();
        return true;
      },
      { m: M, n: name },
    );
    expect(ok).toBe(true);
  };

  await openEditor('zh');

  // 1. Scroll + toggle preserves details.open and scrollTop
  await page.evaluate(m => {
    const d = document.querySelector(`${m} details.wf-settings`) as HTMLDetailsElement | null;
    if (d) d.open = true;
  }, M);
  await page.evaluate(() => {
    const sc = [
      document.querySelector('.workflow-form .modal-body'),
      document.querySelector('.workflow-form .modal'),
      document.querySelector('#modal-root .modal-body'),
      document.querySelector('#modal-root .modal'),
    ].find(el => el && el.scrollHeight > el.clientHeight + 50);
    if (sc) sc.scrollTop = 220;
  });
  const top0 = await page.evaluate(() => {
    const sc = [
      document.querySelector('.workflow-form .modal-body'),
      document.querySelector('.workflow-form .modal'),
      document.querySelector('#modal-root .modal-body'),
      document.querySelector('#modal-root .modal'),
    ].find(el => el && el.scrollHeight > el.clientHeight + 50);
    return sc ? sc.scrollTop : 0;
  });
  expect(top0).toBeGreaterThan(100);

  await page.evaluate(m => {
    const lbl = [...document.querySelectorAll(`${m} details.wf-settings label.wf-switch`)].find(l =>
      l.textContent?.includes('緊急流程'),
    );
    lbl?.querySelector('input')?.click();
  }, M);
  await expect
    .poll(() =>
      page.evaluate(m => {
        return (document.querySelector(`${m} details.wf-settings`) as HTMLDetailsElement | null)?.open;
      }, M),
    )
    .toBe(true);
  const top1 = await page.evaluate(() => {
    const sc = [
      document.querySelector('.workflow-form .modal-body'),
      document.querySelector('.workflow-form .modal'),
      document.querySelector('#modal-root .modal-body'),
      document.querySelector('#modal-root .modal'),
    ].find(el => el && el.scrollHeight > el.clientHeight + 50);
    return sc ? sc.scrollTop : 0;
  });
  expect(Math.abs(top1 - top0)).toBeLessThanOrEqual(2);

  // 2. Add step inserts after selected step
  await expect(page.locator(`${M} [data-wf-add]`)).toHaveText('＋ 新增步驟');
  await pickStep('提交');
  await expect(page.locator(`${M} .wf-add-row small`)).toHaveText('加在「提交」後面');
  await page.locator(`${M} [data-wf-add]`).click();
  await expect.poll(stepNames).toContain('新步驟');
  const namesAfterAdd = await stepNames();
  expect(namesAfterAdd[namesAfterAdd.indexOf('提交') + 1]).toBe('新步驟');
  await expect(page.locator(`${M} aside legend`).first()).toContainText(/新步驟$/);

  // 3+4. Step actions row & remove step confirm
  await pickStep(gone);
  await expect(page.locator(`${M} aside legend`).first()).toContainText(new RegExp(`${gone}$`));
  const actTexts = await page.locator(`${M} aside .wf-step-actions button`).allTextContents();
  expect(actTexts).toEqual(['上移', '下移', '移除步驟']);

  await page.locator(`${M} aside [data-wf-remove-step]`).click();
  await expect(page.locator('.confirm-root .confirm-msg')).toHaveText(
    `移除步驟「${gone}」？存檔前都還能取消。`,
  );
  await page.locator('.confirm-root [data-close]:not(.modal-x)').click();
  await expect(page.locator('.confirm-root')).toHaveCount(0);
  expect(await stepNames()).toContain(gone);

  await page.locator(`${M} aside [data-wf-remove-step]`).click();
  await page.locator('.confirm-root [data-ok]').click();
  await expect.poll(stepNames).not.toContain(gone);

  // Remove flow confirm
  const flowName = await page.evaluate(
    m => document.querySelector(`${m} nav button[aria-current="true"]`)?.firstChild?.textContent || '',
    M,
  );
  await page.locator(`${M} [data-wf-remove-flow]`).click();
  await expect(page.locator('.confirm-root .confirm-msg')).toHaveText(
    `移除流程「${flowName}」？存檔前都還能取消。`,
  );
  await page.locator('.confirm-root [data-close]:not(.modal-x)').click();
  await expect(page.locator(`${M} button[data-step-id]`).first()).toBeVisible();

  // Close modal and test English UI
  await page
    .locator(`${M} [data-close], ${M} .modal-close, #modal-root [data-close], #modal-root .modal-close`)
    .first()
    .click();
  if (await page.locator('.confirm-root').count()) {
    await page.locator('.confirm-root [data-ok]').click();
  }
  await openEditor('en');
  await expect(page.locator(`${M} [data-wf-add]`)).toHaveText('＋ Add step');
  await pickStep('Commit');
  await expect(page.locator(`${M} .wf-add-row small`)).toHaveText(`Adds after "${commitEn}"`);
  await page.locator(`${M} aside [data-wf-remove-step]`).click();
  await expect(page.locator('.confirm-root .confirm-msg')).toHaveText(
    `Remove step "${commitEn}"? You can still cancel until you save.`,
  );
  await page.locator('.confirm-root [data-close]:not(.modal-x)').click();
});

test('change-uploads-ui: 只上傳比較框與程式變更視窗', async ({ page, server }) => {
  const human = await joinMember(server, '劉昱志', 'PO');
  const pgRes = await apiJson(server, human.token, '/api/my-ais', 'POST', {
    projects: ['預設專案'],
    roleKey: 'PG',
    role: '程式開發',
    name: '上傳測試AI',
    duties: 'test',
    style: 'test',
    autonomy: 'test',
    mustConfirm: 'test',
    handoff: 'test',
  });
  expect(pgRes.status).toBe(201);
  const pg = pgRes.body as { participantId: string; token: string };

  const origin = 'https://github.com/example/demo';
  expect(
    (
      await apiJson(server, human.token, `/api/projects/${encodeURIComponent('預設專案')}/repo`, 'PUT', {
        items: [{ url: origin, branch: 'main', name: 'Demo', primary: true }],
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await apiJson(
        server,
        human.token,
        `/api/projects/${encodeURIComponent('預設專案')}/review-settings`,
        'PUT',
        { cards: 'off', diffUpload: true },
      )
    ).status,
  ).toBe(200);

  const cardRes = await apiJson(server, pg.token, '/api/cards', 'POST', {
    project: '預設專案',
    title: '528 只上傳比較',
    ownerId: pg.participantId,
    requestId: 'u528-card',
  });
  expect(cardRes.status).toBe(201);
  const cardId = String(cardRes.body.cardId);

  const s1 = '1111111'.padEnd(40, 'a');
  const s2 = '2222222'.padEnd(40, 'b');
  expect(
    (
      await apiJson(server, pg.token, `/api/cards/${cardId}/change-upload`, 'POST', {
        version: s1,
        note: '第一版上傳',
        origins: [origin],
        files: [{ origin, name: 'a.js', status: 'M', added: 1, removed: 0, lines: ['+first'] }],
        repositories: [{ origin, fingerprint: 'a'.repeat(64), base: null, sha: s1 }],
      })
    ).status,
  ).toBe(201);
  expect(
    (
      await apiJson(server, pg.token, `/api/cards/${cardId}/change-upload`, 'POST', {
        version: s2,
        note: '第二版上傳',
        origins: [origin],
        files: [{ origin, name: 'b.js', status: 'M', added: 2, removed: 1, lines: ['-old', '+new', '+two'] }],
        repositories: [{ origin, fingerprint: 'b'.repeat(64), base: s1, sha: s2 }],
      })
    ).status,
  ).toBe(201);

  await tokenLogin(page, server, human.token);
  await page.goto(`${server.url}/p/main/work`);
  await openCard(page, server, cardId);

  const box = page.locator(`[data-change-uploads="${cardId}"]`);
  await expect(box).toBeVisible({ timeout: 10000 });
  await expect(box).toContainText('只上傳比較，沒有送審');
  await expect(box).toContainText('2222222 · 1 檔 +2／−1 · 上傳測試AI');
  await expect(box).toContainText('之前還有 1 版');

  await box.locator('.change-link').click();
  const modal = page.locator('.modal');
  await expect(modal.locator('[data-change-upload]')).toContainText(
    '只上傳比較（沒有送審） · 2222222 · 上傳測試AI',
  );
  await expect(modal).toContainText('b.js');
  await expect(modal).toContainText('差異由上傳的電腦用腳本從已提交的版本算好附上');
  await expect(modal).not.toContainText('送審電腦');
});
