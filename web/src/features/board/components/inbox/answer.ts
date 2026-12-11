// 行內回答的送出（決策卡、[需確認]、AI 建議）：照舊版 inlineAct 的請求
import { api } from '../../../../shared/api/api';
import { upsertCardInCache, type Card, type Suggestion } from '../../../../shared/cards';
import { t } from '../../../../shared/i18n';
import { uploadAttachments } from '../../../../shared/attachments';
import type { InlineSubmitPayload } from '../../../../shared/inline-answer';
import { alreadyAnswered } from '../../../../shared/auth-reply/already-answered';
import { markAnswered } from '../../../../shared/todo';
import { toast } from '../../../../shared/ui/toast';
import type { InboxWrites } from '../../inbox-queries';

const others = (ids: (string | undefined)[], meId: string) => [
  ...new Set(ids.filter((id): id is string => !!id && id !== meId)),
];

export async function answerConfirm(
  payload: InlineSubmitPayload,
  messageId: string,
  meId: string,
  writes: InboxWrites,
) {
  const message = await api<{
    project?: string;
    text?: string;
    replyFrom?: string[];
    resolution?: unknown;
    author: { participantId: string };
  }>(`/api/messages/${encodeURIComponent(messageId)}`);
  if (await alreadyAnswered({ messageId, ...message }, meId)) {
    toast(t('這則你已經回覆過了，沒有再發一次'));
    await writes.refresh();
    return;
  }
  const project = message.project || 'all';
  const fileIds = await uploadAttachments(payload.itemKey, project);
  await writes.postMessage({
    requestId: payload.requestId,
    text: `[回覆] ${payload.text}`,
    replyToMessageId: messageId,
    recipientIds: others([message.author.participantId], meId),
    project,
    ...(fileIds ? { fileIds } : {}),
  });
  markAnswered([messageId]);
  toast(t('已送出'));
  await writes.refresh();
}

export async function answerDecision(
  payload: InlineSubmitPayload,
  card: Card,
  meId: string,
  writes: InboxWrites,
  onDecided?: () => void,
) {
  const fileIds = await uploadAttachments(payload.itemKey, card.project);
  const files = fileIds ? { fileIds } : {};
  const url = `/api/cards/${encodeURIComponent(card.cardId)}`;
  if (payload.action === 'opinion') {
    await writes.postMessage({
      requestId: payload.requestId,
      text: `[回覆] ${card.cardId}（決策意見）：${payload.text}`,
      cardId: card.cardId,
      project: card.project,
      recipientIds: others([card.decision?.proposer?.participantId], meId),
      ...files,
    });
    toast(t('已送出'));
  } else if (payload.action === 'decide') {
    const result = payload.result!;
    const next = await api<Card>(url + '/decide', {
      method: 'POST',
      body: { result, note: payload.text, version: card.version, ...files },
    });
    onDecided?.();
    upsertCardInCache(writes.client, next);
    toast(
      result === '要求補充'
        ? t(`已請 ${next.waitFor?.name || t('提案人')} 補充`)
        : t(`已記錄決定：${result}`),
    );
  } else if (payload.action === 'defer') {
    const next = await api<Card>(url + '/defer', {
      method: 'POST',
      body: { reason: payload.text, version: card.version, ...files },
    });
    upsertCardInCache(writes.client, next);
    toast(t('已暫緩，會從「要你處理」移出；要繼續請到「工作」按「恢復」'));
  }
  await writes.refresh();
}

export async function answerSuggestion(
  payload: InlineSubmitPayload,
  g: Suggestion,
  meId: string,
  writes: InboxWrites,
) {
  const what =
    g.kind === 'create'
      ? `建立卡片「${g.create?.title ?? ''}」`
      : `${g.card?.cardId ?? ''} 狀態改為「${g.to}」`;
  const skip = payload.action === 'sugg-skip';
  if (skip)
    await api(`/api/suggestions/${encodeURIComponent(g.suggestionId)}/skip`, { method: 'POST', body: {} });
  await writes.postMessage({
    requestId: payload.requestId,
    text: `[回覆] ${skip ? '略過了你的建議' : '關於你的建議'}（${what}）：${payload.text}`,
    ...(g.card?.cardId ? { cardId: g.card.cardId } : {}),
    project: g.project || 'all',
    recipientIds: others([g.from?.participantId], meId),
  });
  toast(t('已送出'));
  await writes.refresh();
}
