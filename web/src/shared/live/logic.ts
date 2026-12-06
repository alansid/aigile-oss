// 即時更新純函式：輪詢節奏（前景 15 秒／背景或 SSE 60 秒／失敗 5 秒）、SSE 區塊解析、訊息增量合併
import type { LiveMessage, LiveSseEvent, MessagesCacheState } from './types.ts';

/** 規範 3.4：前景訊息輪詢 15 秒、背景或 SSE 連線中 60 秒、失敗重試 5 秒 */
export const POLL_FOREGROUND_MS = 15_000;
export const POLL_BACKGROUND_MS = 60_000;
export const POLL_ERROR_MS = 5_000;

/** 成員與通知：前景 30 秒，閒置超過 2 分鐘放慢到 5 分鐘 */
export const IDLE_THRESHOLD_MS = 120_000;
export const SLOW_POLL_ACTIVE_MS = 30_000;
export const SLOW_POLL_IDLE_MS = 300_000;

/** 卡片增量同步：工作頁 30 秒、其他頁 90 秒；團隊狀態 5 分鐘 */
export const CARD_SYNC_WORK_MS = 30_000;
export const CARD_SYNC_OTHER_MS = 90_000;
export const TEAM_POLL_MS = 300_000;

/** SSE 重連間隔與事件合併延遲 */
export const SSE_RETRY_AFTER_CLOSE_MS = 3_000;
export const SSE_RETRY_AFTER_ERROR_MS = 15_000;
export const SSE_COALESCE_MS = 150;

/** catchUp 卡住保護與 pullSoon 延遲 */
export const CATCHUP_STUCK_MS = 20_000;
export const PULL_SOON_MS = 250;
export const CONN_BANNER_THRESHOLD = 2;

export function nextPollDelay(params: { ok: boolean; hidden: boolean; sseOn: boolean }): number {
  if (!params.ok) return POLL_ERROR_MS;
  if (params.hidden || params.sseOn) return POLL_BACKGROUND_MS;
  return POLL_FOREGROUND_MS;
}

export function isUserIdle(now: number, lastInput: number): boolean {
  return now - lastInput > IDLE_THRESHOLD_MS;
}

export function shouldSlowPoll(params: {
  hidden: boolean;
  now: number;
  lastSlowPoll: number;
  lastInput: number;
}): boolean {
  if (params.hidden) return false;
  const interval = isUserIdle(params.now, params.lastInput) ? SLOW_POLL_IDLE_MS : SLOW_POLL_ACTIVE_MS;
  return params.now - params.lastSlowPoll > interval;
}

export function shouldSyncCards(params: {
  hidden: boolean;
  loaded: boolean;
  now: number;
  lastSync: number;
  onWorkPage: boolean;
}): boolean {
  if (params.hidden || !params.loaded) return false;
  const interval = params.onWorkPage ? CARD_SYNC_WORK_MS : CARD_SYNC_OTHER_MS;
  return params.now - params.lastSync > interval;
}

export function shouldPollTeam(params: { hidden: boolean; now: number; lastTeamPoll: number }): boolean {
  return !params.hidden && params.now - params.lastTeamPoll > TEAM_POLL_MS;
}

/** 連續失敗 2 次（約 10 秒）才顯示斷線橫幅，成功立即收起 */
export function nextConnBanner(prevFails: number, ok: boolean): { fails: number; down: boolean } {
  if (ok) return { fails: 0, down: false };
  const fails = prevFails + 1;
  return { fails, down: fails >= CONN_BANNER_THRESHOLD };
}

/** 解析 SSE chunk 緩衝，切出完整 `\n\n` 事件區塊並保留未完整尾段 */
export function parseSseBuffer(buffer: string): { events: LiveSseEvent[]; rest: string } {
  const events: LiveSseEvent[] = [];
  let rest = buffer;
  let idx: number;
  while ((idx = rest.indexOf('\n\n')) >= 0) {
    const block = rest.slice(0, idx);
    rest = rest.slice(idx + 2);
    const kind = /^event:\s*(.+)$/m.exec(block)?.[1]?.trim() ?? '';
    const raw = /^data:\s*(.*)$/m.exec(block)?.[1] ?? '';
    if (kind && kind !== 'hello' && kind !== 'bye') {
      events.push({ kind, raw });
    }
  }
  return { events, rest };
}

export function isMessageStructureEvent(
  kind: string,
): kind is 'message_deleted' | 'message_restored' | 'messages_cleared' | 'messages_restored' {
  return (
    kind === 'message_deleted' ||
    kind === 'message_restored' ||
    kind === 'messages_cleared' ||
    kind === 'messages_restored'
  );
}

/** 增量合併訊息到快取：依 messageId 去重更新，新訊息接在尾端，不破壞既有順序 */
export function mergeMessages(
  prev: MessagesCacheState | undefined,
  incoming: LiveMessage[],
  nextCursor: string | null,
  now = Date.now(),
): MessagesCacheState {
  const baseItems = prev?.items ?? [];
  if (!incoming.length) {
    return {
      items: baseItems,
      nextCursor: nextCursor ?? prev?.nextCursor ?? null,
      lastMessageAt: prev?.lastMessageAt ?? 0,
    };
  }

  const indexById = new Map<string, number>();
  const items = baseItems.slice();
  for (let i = 0; i < items.length; i++) indexById.set(items[i].messageId, i);

  for (const msg of incoming) {
    const existingIdx = indexById.get(msg.messageId);
    if (existingIdx !== undefined) {
      items[existingIdx] = { ...items[existingIdx], ...msg };
    } else {
      indexById.set(msg.messageId, items.length);
      items.push(msg);
    }
  }

  return {
    items,
    nextCursor: nextCursor ?? prev?.nextCursor ?? null,
    lastMessageAt: now,
  };
}
