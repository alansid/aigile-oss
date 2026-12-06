// UX 第二輪 6 條差異驗證（R3、R4、R6、R7、R8、訊息時間格式；1280 寬中英文）
import { expect } from '@playwright/test';
import { react, test } from './server';
import { ok, tokenLogin } from './settings-helpers';

// 只有 React 版有這些畫面；舊版沒有，跑下去會卡到逾時（CI 曾因此超過 40 分鐘）
test.skip(process.env.WEB !== 'react', '舊版沒有這個畫面');

test.use({ viewport: { width: 1280, height: 800 } });

test('UX 第二輪 6 條差異：R3 訊息列、R4 附件頁、R6/R7/R8 抽屜、全站搜尋時間格式', async ({
  page,
  server,
}) => {
  test.setTimeout(120_000);
  const boss = await ok(server, null, '/api/join', 'POST', { name: '劉昱志', role: 'PO' });
  const bossId = boss.participant.participantId as string;
  const ai = await ok(server, boss.token, '/api/my-ais', 'POST', {
    projects: ['預設專案'],
    roleKey: 'PG',
    role: '程式開發',
    name: 'DemoAI',
    duties: 'x',
    style: 'x',
    autonomy: 'x',
    mustConfirm: 'x',
    handoff: 'x',
  });
  const aiId = ai.participantId as string;

  // 發一則知會訊息（[通知] + FYI to you）
  await ok(server, ai.token, '/api/messages', 'POST', {
    requestId: 'r3-fyi',
    project: '預設專案',
    text: '[通知] 進度同步給 @劉昱志',
    recipientIds: [bossId],
    replyFrom: [],
  });

  // 建一張「已完成但未驗收」的卡（AI 做完，非待確認）：舊版顯示 In review／等確認，且不出現 Action needed/Verify、Your review，也不出現子卡按鈕/No parent
  const card = await ok(server, ai.token, '/api/cards', 'POST', {
    requestId: 'r678-card',
    project: '預設專案',
    type: '工作',
    status: '進行中',
    title: '已完成待對照卡片',
    ownerId: aiId,
  });
  await ok(server, ai.token, `/api/cards/${encodeURIComponent(card.cardId)}`, 'PATCH', { status: '已完成' });

  await tokenLogin(page, server, boss.token, '/');

  for (const lang of ['en', 'zh'] as const) {
    const en = lang === 'en';
    await page.evaluate(l => localStorage.setItem('aigile-lang', l), lang);

    // R3：訊息頁排版
    await page.goto(server.url + '/p/main/messages');
    if (!react) await page.locator('#messages .flow-line').first().click();
    await expect(page.locator('#messages .msg').first()).toBeVisible();
    const msgAv = await page
      .locator('#messages .msg-head .avatar')
      .first()
      .evaluate(e => Math.round(e.getBoundingClientRect().width));
    expect(msgAv).toBe(react ? 22 : 32);

    const fyi = page.locator(react ? '#messages .apill.fyi.me' : '#messages .msg-line1 .to-h').first();
    await expect(fyi).toBeVisible();
    const fyiGeo = await fyi.evaluate(el => {
      const line = el.closest('.msg-line1')!.getBoundingClientRect();
      const time = el.closest('.msg-line1')!.querySelector('.msg-time')!.getBoundingClientRect();
      const pill = el.getBoundingClientRect();
      return {
        pillRight: pill.right,
        timeLeft: time.left,
        pillLeft: pill.left,
        lineMid: line.left + line.width / 2,
      };
    });
    expect(fyiGeo.pillRight).toBeLessThanOrEqual(fyiGeo.timeLeft + 2);
    if (react) expect(fyiGeo.pillLeft).toBeGreaterThan(fyiGeo.lineMid);

    const searchW = await page
      .locator('.msg-desktop-tools > .msg-q, #tb-page .msg-q')
      .first()
      .evaluate(e => Math.round(e.getBoundingClientRect().width));
    expect(searchW).toBe(react || !en ? 220 : 204);

    const atBox = await page.locator('#at-btn').evaluate(e => {
      const r = e.getBoundingClientRect();
      return [Math.round(r.width), Math.round(r.height)];
    });
    expect(atBox).toEqual([44, 44]);

    const attBox = await page
      .locator('.composer-tools .attach')
      .first()
      .evaluate(e => {
        const r = e.getBoundingClientRect();
        return [Math.round(r.width), Math.round(r.height)];
      });
    expect(attBox).toEqual([44, 44]);

    // R4：訊息附件頁
    await page.goto(server.url + '/p/main/files');
    await page.locator('[data-tb-files-tab="att"], [data-files-tab="att"]').first().click();
    await expect(page.locator('#files-list')).toBeVisible();
    await expect(
      page.locator(react ? '#tb-page .files-desktop-tools button' : '#tb-page [data-tb-files-up]', {
        hasText: en ? 'Upload' : '上傳',
      }),
    ).toBeVisible();
    if (en) {
      await expect(page.locator('#files-list')).toContainText(
        'PDF, DOCX, XLSX, PPTX, MD, TXT, PNG, or JPG only, up to 2 MB per file. Do not upload customers’ personal data.',
      );
    }
    await page.locator('#files-list details.audit summary').click();
    if (en) {
      await expect(page.locator('#files-list details.audit')).toContainText(
        'Shows only file records from your projects and your own actions.',
      );
      await expect(page.locator('#files-list details.audit')).toContainText(
        'The full audit log is in Admin settings ›',
      );
    }

    // R6 / R7 / R8：抽屜
    await page.goto(`${server.url}/p/main/work`);
    await page.getByText('已完成待對照卡片').first().click();
    const drawer = page.locator('.drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer.locator('.dside')).toContainText(en ? 'In review' : '等確認');
    await expect(drawer.locator('.dside')).not.toContainText(en ? 'Your review' : '等你驗收');
    await expect(drawer.locator('.now-acts')).toHaveCount(0);
    await expect(drawer.locator('[data-card-family]')).not.toContainText(
      en ? '+ Add existing' : '＋加現有卡',
    );
    await expect(drawer.locator('[data-card-family]')).not.toContainText(en ? 'No parent' : '沒有母卡');

    // 訊息時間格式：全站搜尋
    await page.keyboard.press('Escape');
    await page.locator('[data-search-open], .tb-search-toggle').first().click();
    const srInput = page
      .locator('.search-modal-form input[type="search"], .tb-search-box input[name="q"]')
      .first();
    await srInput.fill('進度同步');
    await srInput.press('Enter');
    const msgHit = page.locator('[data-sr-msg] .sr-m, .sr-row .sr-m').first();
    await expect(msgHit).toBeVisible();
    await expect(msgHit).toHaveText(/^\d{1,2}\/\d{1,2} \d\d:\d\d · /);
    await page.keyboard.press('Escape');
  }
});
