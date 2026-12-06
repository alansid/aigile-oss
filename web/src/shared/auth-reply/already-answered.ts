// 已經用「回覆」或別處回過了，還按選項鈕：不重複發文（PLAT-697）
import { api } from '../api/api';
import { markAnswered } from '../todo';

interface Asked {
  messageId: string;
  text?: string;
  replyFrom?: string[];
  resolution?: unknown;
}

/** [需確認] 輪到我回、但伺服器的「等人決定」清單已經沒有這則＝別處回過了。查不到、清單滿了（>=30）都當沒回過 */
export async function alreadyAnswered(message: Asked, meId: string): Promise<boolean> {
  if (!/^\s*\[需確認\]/.test(message.text ?? '')) return false;
  if (message.resolution) return false; // 被標「已處理（未回覆）」後重新開啟補答，不算回過
  const from = message.replyFrom;
  if (from?.length && !from.includes(meId)) return false; // 不是問我的，清單本來就不會有
  const team = await api<{ decisions?: { messageId?: string | null }[] }>('/api/team-status').catch(
    () => null,
  );
  const open = team?.decisions ?? [];
  if (!team || open.length >= 30 || open.some(d => d.messageId === message.messageId)) return false;
  markAnswered([message.messageId]);
  return true;
}
