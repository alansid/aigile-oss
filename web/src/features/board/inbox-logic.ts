// 收件匣純函式：「給你知道的」清單、安全通知與角色變更的文字
import { isClosedStatus } from '../../shared/cards/logic.ts';
import { cardOfConfirm, cardRefsIn, inView, legacyConfirms, todoContext } from '../../shared/todo/logic.ts';
import type { AccountNotice, Notice, TodoInput } from '../../shared/todo/types.ts';

/** 「給你知道的」：不是要你回、不是私訊；已經在「要你處理」的 [需確認]、已經決定完的決策卡不列 */
export function noteList(input: TodoInput, view: string): Notice[] {
  const ctx = todoContext(input);
  const dup = new Set(legacyConfirms(ctx).map(d => d.messageId));
  const decided = (n: Notice) =>
    cardRefsIn(input.texts.get(n.messageId) || n.preview || '', ctx.cards, ctx.projectCodes).some(id => {
      const c = ctx.cards.get(id);
      return c?.type === '決策' && (!!c.decision?.result || isClosedStatus(c.status));
    });
  return input.notices.filter(
    n =>
      !n.dm &&
      n.ask !== true &&
      inView(n.project, view) &&
      !dup.has(n.messageId) &&
      !cardOfConfirm(n.messageId, n.preview ?? '', ctx) &&
      !decided(n),
  );
}

const device = (detail: string) => String(detail || '').replace(/^[^·]+·\s*/, '');

/** 安全通知（只存在本人帳號）：回傳 [內容, 提示] */
export function securityText(n: AccountNotice, when: string, tr: (s: string) => string): [string, string] {
  const from = device(n.detail);
  const check = tr('不是你？到「我的裝置」登出它並改密碼。');
  if (n.kind === 'password_login') return [tr(`有新裝置用你的帳號密碼登入：${from} · ${when}。`), check];
  if (n.kind === 'rescue_login')
    return [
      tr(`有裝置用主機救援連結登入你的帳號：${from} · ${when}。`),
      tr('不是你？到「我的裝置」登出它，並檢查誰有主機部署權限。'),
    ];
  if (n.kind === 'login_code_read')
    return [
      tr(`有裝置讀取了你的登入碼：${from} · ${when}。`),
      tr('不是你？到「我的裝置」登出它，並換一組登入碼（舊的會失效）。'),
    ];
  if (n.kind === 'password_reset') {
    const name = /^(其他)?$/.test(from.trim()) ? tr('不明裝置') : from;
    return [
      tr(`用一台已登入的裝置（${name}）重設了你的密碼，沒有填目前密碼 · ${when}。其他裝置都已登出。`),
      tr('不是你？請管理員在「成員管理」按「重設登入」，再檢查「我的裝置」。'),
    ];
  }
  return [
    tr(`主機產生了一次性救援登入連結（${n.detail}）· ${when}，15 分鐘內有效。`),
    tr('不是你或你的團隊？請檢查誰有主機部署權限。'),
  ];
}

const ASK_TAIL = /：打開這張卡，在流程(?:那一題選答案|那一步按同意或退回|那一步勾)。/g;
/** 「要你回覆」的預覽：收合時壓成一行，展開保留換行 */
export const askShown = (text: string, open: boolean) => {
  const clean = String(text || '').replace(ASK_TAIL, '。');
  return open ? clean.trim() : clean.replace(/\s+/g, ' ').trim();
};
