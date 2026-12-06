// 已經用「回覆」或別處回過了，還按選項鈕：不重複發文（PLAT-697）
import { api } from '../api/api';
import { markAnswered } from '../todo';
import type { GrantAsk } from './logic';

interface Asked {
  messageId: string;
  text?: string;
  replyFrom?: string[];
  resolution?: unknown;
}

/** [需確認] 輪到我回、但伺服器的「等人決定」清單已經沒有這則＝別處回過了。查不到、清單滿了（>=30）都當沒回過 */
export async function alreadyAnswered(
  message: Asked,
  meId: string,
  explicitGrants: GrantAsk[] = [],
): Promise<boolean> {
  if (!/^\s*\[需確認\]/.test(message.text ?? '')) return false;
  if (message.resolution) return false; // 被標「已處理（未回覆）」後重新開啟補答，不算回過
  const from = message.replyFrom;
  if (from?.length && !from.includes(meId)) return false; // 不是問我的，清單本來就不會有
  const team = await api<{ decisions?: { messageId?: string | null }[] }>('/api/team-status').catch(
    () => null,
  );
  const open = team?.decisions ?? [];
  if (!team || open.length >= 30 || open.some(d => d.messageId === message.messageId)) return false;
  // Only retry an explicitly early approval after the server confirms that the
  // corresponding protected step is now ready. Fetch errors keep deduplication.
  try {
    const fresh = await api<{
      approvals?: {
        action: string;
        sha?: string;
        done?: boolean;
        shaMismatch?: unknown;
        batch?: { valid?: boolean };
        card?: { cardId: string; stepName: string };
        by?: { participantId?: string }[];
        earlyIgnored?: { by?: { participantId?: string } }[];
        typedOkIgnored?: { by?: { participantId?: string } }[];
      }[];
    }>(`/api/messages/${encodeURIComponent(message.messageId)}`);
    const actions: Record<GrantAsk['act'], string> = {
      commit: 'commit',
      push: 'pushMain',
      部署: 'deploy',
      正式庫遷移: 'migrate',
    };
    for (const approval of fresh.approvals ?? []) {
      if (
        approval.done !== false ||
        !Array.isArray(approval.by) ||
        approval.shaMismatch ||
        approval.batch?.valid === false ||
        approval.by?.some(person => person.participantId === meId) ||
        !explicitGrants.some(g => actions[g.act] === approval.action && g.sha === approval.sha)
      )
        continue;
      const typed = approval.typedOkIgnored?.some(entry => entry.by?.participantId === meId);
      const early =
        approval.action === 'commit' &&
        approval.earlyIgnored?.some(entry => entry.by?.participantId === meId);
      if (!typed && !early) continue;
      if (typed && !approval.card) return false;
      if (!approval.card?.cardId) continue;
      const card = await api<{ workflow?: { next?: { action: string; name: string }[] } }>(
        `/api/cards/${encodeURIComponent(approval.card.cardId)}`,
      );
      if (
        card.workflow?.next?.some(
          step => step.action === approval.action && step.name === approval.card?.stepName,
        )
      )
        return false;
    }
  } catch {
    // Keep the existing duplicate check when current server state is unavailable.
  }
  markAnswered([message.messageId]);
  return true;
}
