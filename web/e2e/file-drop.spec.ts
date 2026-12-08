// 群組訊息清單與卡片輸入區拖曳檔案：經過顯示「放開即可附加」提示框、移開消失、放開加入附件
import { expect, type Locator, type Page } from '@playwright/test';
import { react, test } from './server';
import { ok, tokenLogin } from './settings-helpers';

async function createFileTransfer(page: Page, name: string, type = 'text/plain', text = 'drop test') {
  return page.evaluateHandle(
    ({ fileName, mime, content }) => {
      const dt = new DataTransfer();
      dt.items.add(new File([content], fileName, { type: mime }));
      return dt;
    },
    { fileName: name, mime: type, content: text },
  );
}

async function assertDragOverlayLifecycle(page: Page, target: Locator, fileName: string) {
  const dt = await createFileTransfer(page, fileName);
  await target.dispatchEvent('dragenter', { dataTransfer: dt });
  await expect(target).toHaveClass(/drop-over/);
  await expect(target).toHaveAttribute('data-drop-hint', /放開即可附加|Drop files to attach/);

  await target.dispatchEvent('dragleave', { dataTransfer: dt });
  await expect(target).not.toHaveClass(/drop-over/);

  await target.dispatchEvent('dragenter', { dataTransfer: dt });
  await expect(target).toHaveClass(/drop-over/);
  await target.dispatchEvent('drop', { dataTransfer: dt });
  await expect(target).not.toHaveClass(/drop-over/);
}

test('file drop: 群組訊息清單與卡片輸入區拖放檔案皆顯示提示並加入附件', async ({ page, server }) => {
  test.skip(!react, 'React UI only');
  test.slow();

  const joined = (await ok(server, null, '/api/join', 'POST', { name: 'DropUser', role: 'PO' })) as {
    token: string;
    participant: { participantId: string };
  };
  const project = (
    (await ok(server, joined.token, '/api/projects')) as { items: Array<{ id: string; slug?: string }> }
  ).items[0]!;
  const slug = encodeURIComponent(project.slug || project.id);

  const cardId = (
    (await ok(server, joined.token, '/api/cards', 'POST', {
      project: project.id,
      title: '拖檔測試卡片',
      type: '工作',
      requestId: 'drop-card-1',
      ownerId: joined.participant.participantId,
      status: '進行中',
    })) as { cardId: string }
  ).cardId;

  await page.setViewportSize({ width: 1280, height: 850 });

  // 1. 群組訊息清單拖檔 -> 加到訊息編輯框附件區
  await tokenLogin(page, server, joined.token, `/p/${slug}/messages`);
  const msgList = page.locator('#messages');
  await expect(msgList).toBeVisible({ timeout: 10000 });
  await assertDragOverlayLifecycle(page, msgList, 'list-drop.txt');
  await expect(page.locator('[data-testid="msg-composer"]')).toContainText('list-drop.txt');

  // 2. 卡片輸入區（回覆/留言與記一筆）拖檔 -> 加成卡片附件
  await tokenLogin(page, server, joined.token, `/p/${slug}/work#card/${cardId}`);
  const openComposeBtn = page.locator('[data-act="compose-open"]');
  await expect(openComposeBtn).toBeVisible({ timeout: 10000 });
  await openComposeBtn.click();
  const replyBox = page.locator(`[data-inl-root="k:${cardId}"] .att-box`);
  await expect(replyBox).toBeVisible({ timeout: 10000 });
  await assertDragOverlayLifecycle(page, replyBox, 'card-reply.txt');
  await expect(replyBox).toContainText('card-reply.txt');

  await page.locator('[data-cmode="note"]').click();
  const noteBox = page.locator('.dcompose .att-box');
  await expect(noteBox).toBeVisible({ timeout: 5000 });
  await assertDragOverlayLifecycle(page, noteBox, 'card-note.txt');
  await expect(noteBox).toContainText('card-note.txt');
});
