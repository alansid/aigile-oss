// 重設一個人的登入（帳號與救援、成員兩頁共用）
import { api } from '../../../shared/api/api';
import { L } from '../../../shared/i18n';
import { confirmDialog } from '../../../shared/ui/confirm';
import { toast } from '../../../shared/ui/toast';
import type { AdminParticipant } from '../types';
import type { InviteOut } from './invite-modals';

/** 回傳一次性邀請連結；取消或失敗回 null */
export async function resetLogin(p: AdminParticipant): Promise<InviteOut | null> {
  const ok = await confirmDialog({
    title: L(`重設 ${p.name} 的登入？`, `Reset sign-in for ${p.name}?`),
    confirmText: L('重設登入', 'Reset sign-in'),
    danger: true,
    message: L(
      `會登出 ${p.name} 所有裝置、作廢他的舊登入碼、清掉他的帳號密碼，並產生一個新的邀請連結讓他重新登入。`,
      `Signs out all devices for ${p.name} and generates a one-time invite link.`,
    ),
  });
  if (!ok) return null;
  try {
    return await api<InviteOut>(`/api/participants/${encodeURIComponent(p.participantId)}/reset-login`, {
      method: 'POST',
    });
  } catch (err) {
    toast((err as Error).message);
    return null;
  }
}
