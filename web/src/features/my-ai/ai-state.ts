// 一隻 AI 的現況判斷。門檻與順序照舊版
import type { MyAi } from './types.ts';

const ALIVE_MS = 20 * 60_000; // 跟伺服器 AI 在線門檻一樣（待命心跳 15 分鐘一次）
const LINK_MS = 3 * 60_000; // 視窗開好後等 AI 連上的時間
const SEEN_SLACK = 25_000; // 伺服器 20 秒才記一次 AI 心跳，開窗前一點點打過的也算連上
const parsed = (iso: string | undefined) => Date.parse(iso || '') || 0;

export function tokenLevel(expiresAt: string | undefined, now: number) {
  if (!expiresAt) return null; // 沒有到期時間（雲端 AI 的 Token 只在伺服器裡用、不會過期）
  const left = Date.parse(expiresAt) - now;
  if (!(left > 0)) return 'expired';
  if (left <= 2 * 3600_000) return '2h';
  if (left <= 24 * 3600_000) return '24h';
  return null;
}
export const seen = (ai: MyAi) => parsed(ai.lastSeenAt);
export const needsToken = (ai: MyAi, now: number) =>
  ai.status === 'active' && tokenLevel(ai.expiresAt, now) !== null;
// 接上過＝平台收過它的連線，或啟動器開的視窗還在
export const isConnected = (ai: MyAi) => !!(ai.lastSeenAt || ai.launcher?.running || ai.launcher?.window);
// 從網頁停好了、之後沒有再連上來（自己再開或按啟動就不算）
export const isStopped = (ai: MyAi) =>
  !!ai.launcher?.stopped && Date.parse(ai.launcher.stopped.at) + 5000 >= parsed(ai.lastSeenAt);
export const canRun = (ai: MyAi, tool: string) => !ai.cloud && !['copilot', 'other'].includes(tool);
export const runtimeOf = (ai: MyAi) => (ai.runtime && !ai.runtime.stale ? ai.runtime : null);

// AI 本身有回應才算活著：看它自己的心跳，不看啟動器；最後一個視窗關掉、或 Token 重發之後沒再出聲就不算
export function isAlive(ai: MyAi, now: number) {
  const s = seen(ai);
  return (
    !ai.forceStop?.state &&
    !!s &&
    now - s < ALIVE_MS &&
    s > parsed(ai.launcher?.lastClosed?.at) + 5000 &&
    s > parsed(ai.reissuedAt)
  );
}
export function isLinking(ai: MyAi, now: number) {
  const w = ai.launcher?.window;
  if (!w || !w.online || w.stopping || now - ai.openedAt >= LINK_MS) return false;
  return !w.canStop || seen(ai) < ai.openedAt - SEEN_SLACK;
}
export const linked = (ai: MyAi) => seen(ai) >= ai.openedAt - SEEN_SLACK;
export const stopLate = (w: { until?: string; done?: boolean; now?: boolean }, now: number) =>
  !!w.until && !w.done && !w.now && Date.parse(w.until) <= now;
export const minutes = (ms: number) => Math.max(1, Math.floor(ms / 60000));
