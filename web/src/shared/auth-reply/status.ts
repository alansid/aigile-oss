// [需確認] 回過了沒、同意算不算數（舊版 authHtml／answeredHtml 的判斷）
import { grantLabelPair, type GrantAct, type GrantAsk } from './logic.ts';
import type { Approval, AuthMessage } from './types.ts';

export interface Person {
  participantId: string;
  memberType?: string;
  roleKey?: string;
}

export const typedIgnoredIds = (approvals: Approval[] = []) =>
  new Set(approvals.filter(a => !a.done).flatMap(a => (a.typedOkIgnored ?? []).map(x => x.replyId)));

export const earlyIds = (approvals: Approval[] = []) =>
  new Set(approvals.filter(a => !a.done).flatMap(a => (a.earlyIgnored ?? []).map(x => x.replyId)));

export const voidedBatch = (approvals: Approval[] = []) =>
  approvals.find(a => a.batch?.valid === false)?.batch;

export interface AnswerState {
  /** 要顯示成「已回覆」的那則 */
  sent?: AuthMessage;
  /** 有人回過或 PO 記了決策：快速回覆收起來 */
  answered: boolean;
  /** 打字的同意沒算數：按鈕留著讓人補按 */
  retry: boolean;
}

export function answerState(
  message: AuthMessage,
  replies: AuthMessage[],
  meId: string,
  people: Person[],
  asks: { commitAsk: boolean; pushAsk: boolean },
): AnswerState {
  const who = (r: AuthMessage) => people.find(p => p.participantId === r.author?.participantId);
  const isMine = (r: AuthMessage) => r.author?.participantId === meId;
  const type = (r: AuthMessage) => who(r)?.memberType ?? r.author?.memberType;
  const human = replies.filter(r => type(r) === 'human');
  // 同時請 commit 和 push：同意 push 的回覆不能算成 commit 已回
  const counted =
    asks.commitAsk && asks.pushAsk ? human.filter(r => !(r.text ?? '').includes('同意 push：')) : human;
  const sent = counted.find(isMine) ?? counted[0];
  const decided = replies.some(
    r =>
      !isMine(r) &&
      type(r) === 'ai' &&
      (who(r)?.roleKey ?? r.author?.roleKey) === 'PO' &&
      /^\s*\[決策紀錄/.test(r.text ?? ''),
  );
  const retry =
    !!sent &&
    !asks.commitAsk &&
    !asks.pushAsk &&
    (message.approvals ?? []).some(a => (a.typedOkIgnored?.length || a.earlyIgnored?.length) && !a.done);
  return { sent, answered: !!sent || decided, retry };
}

/** 代答／代為暫緩的開頭 */
export const PROXY_RE = /^((?:代答|代為暫緩)（[^）\n]{1,30}）)[:：]?\s*/;

const GRANT_REPLY_RE =
  /^同意[ \t]*(commit|push|部署|正式庫遷移)[:：]([0-9a-f]{40}(?:[0-9a-f]{24})?)(?:（([^）]{1,80})）)?$/;

/** 送出的完整同意句縮成跟按鈕一樣的短句；開頭不是同意句就回 null */
export function grantReplyShort(body: string): { zh: string; en: string } | null {
  const lines = body.split('\n');
  const grants: GrantAsk[] = [];
  while (lines.length) {
    const x = GRANT_REPLY_RE.exec(lines[0]!.trim());
    if (!x) break;
    grants.push({ act: x[1] as GrantAct, sha: x[2]!, repo: x[3] ?? '' });
    lines.shift();
  }
  if (!grants.length) return null;
  const rest = lines.join(' ').trim();
  const label = grantLabelPair(grants);
  return { zh: label.zh + (rest ? '。' + rest : ''), en: label.en + (rest ? '. ' + rest : '') };
}

/** 「選 A」「問題1 選 B」標出已選的選項 */
export function answerPicks(
  qs: { no: number; opts: { key: string }[] }[],
  body: string,
): Record<number, string> {
  const text = body.trim();
  const picks: Record<number, string> = {};
  for (const x of text.matchAll(/問題\s*(\d+)\s*[:：]?\s*選?\s*([A-F①-⑥])/g)) {
    const i = qs.findIndex(q => q.no === Number(x[1]));
    if (i >= 0 && qs[i]!.opts.some(o => o.key === x[2])) picks[i] = x[2]!;
  }
  if (qs.length === 1 && !picks[0]) {
    const x = /^(?:選\s*)?([A-F①-⑥])(?![A-Za-z0-9])/.exec(text);
    if (x && qs[0]!.opts.some(o => o.key === x[1])) picks[0] = x[1]!;
  }
  return picks;
}
