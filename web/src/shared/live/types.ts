// 即時更新（SSE /api/live ＋ 游標增量輪詢）共用型別

export interface LiveMessage {
  messageId: string;
  sequence?: number;
  project?: string;
  text?: string;
  author?: { participantId: string; name?: string; memberType?: string };
  cardId?: string | null;
  createdAt?: string;
  [key: string]: unknown;
}

export interface MessagesCacheState {
  items: LiveMessage[];
  nextCursor: string | null;
  lastMessageAt: number;
}

export interface LiveSseEvent {
  kind: string;
  raw: string;
}

export interface LiveStatus {
  /** SSE /api/live 目前是否連線中 */
  sseConnected: boolean;
  /** 連續失敗 2 次（約 10 秒）時為 true，顯示頂端斷線橫幅 */
  connDown: boolean;
  /** 最後收到 SSE 事件的時間（ISO 字串） */
  lastEventAt: string | null;
}

export interface MessageDeleteEvent {
  kind: 'message_deleted' | 'message_restored' | 'messages_cleared' | 'messages_restored';
  project?: string;
  id?: string;
}

export interface LiveListeners {
  onMessageDelete?: (event: MessageDeleteEvent) => void;
  onJoinDecided?: (payload: Record<string, unknown>) => void;
  onProjectRequestsUpdated?: () => void;
  onNewMessages?: (items: LiveMessage[]) => void;
}
