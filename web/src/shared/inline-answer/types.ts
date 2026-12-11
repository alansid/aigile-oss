// 行內回答元件介面：待你處理（看板甲）與卡片抽屜（看板乙）共用
import type { ReactNode } from 'react';
import type { Participant } from '../api/types';
import type { Card, Suggestion } from '../cards/types';

/** 行內回答類型：需確認訊息、一般卡片、決策卡、AI 建議 */
export type InlineAnswerKind = 'confirm' | 'card' | 'decision' | 'sugg';

/** 鍵名前綴照舊版：m:訊息、c:決策卡、s:建議、k:一般卡片 */
export type InlineAnswerKey = `m:${string}` | `c:${string}` | `s:${string}` | `k:${string}` | `q:${string}`;

export type InlineAnswerAction = 'send' | 'opinion' | 'decide' | 'defer' | 'sugg-note' | 'sugg-skip';

export interface InlineRecipient {
  id: string;
  name: string;
  shortCode: string;
  why: string;
}

export interface InlineSubmitPayload {
  itemKey: InlineAnswerKey;
  kind: InlineAnswerKind;
  action: InlineAnswerAction;
  text: string;
  /** 決策卡按下具體選項或「不同意」「要求補充」時的結果文字 */
  result?: string;
  /** 一般卡片實際要通知的成員（已排除使用者按 × 移除者） */
  recipients: InlineRecipient[];
  /** 冪等鍵：重試沿用同一把，避免重複發文 */
  requestId: string;
}

/** 附件格插槽介面：BM3C 附件格完成後可直接注入，不產生循環相依 */
export interface InlineAttachmentAdapter {
  hasFiles: (key: InlineAnswerKey) => boolean;
  renderGrid?: (key: InlineAnswerKey) => ReactNode;
  renderPickButton?: (key: InlineAnswerKey) => ReactNode;
  clear?: (key: InlineAnswerKey) => void;
}

export interface InlineAnswerProps {
  itemKey: InlineAnswerKey;
  kind: InlineAnswerKind;
  undoReply?: boolean;
  meId: string;
  card?: Card;
  suggestion?: Suggestion;
  /** 專案內可通知的成員（kind='card' 時用於 @ 與「會通知」名單） */
  members?: Participant[];
  /** 一般卡片是否將送出鈕標為主色（預設 true） */
  emphasizeSend?: boolean;
  /** 可選附件格介面 */
  attachments?: InlineAttachmentAdapter;
  /** 點 @ 按鈕時的額外回呼（例：開啟提及選單） */
  onAtClick?: (textarea: HTMLTextAreaElement | null) => void;
  /** 送出動作處理；回傳 Promise，成功時元件自動清草稿、失敗保留草稿並顯示錯誤 */
  onSubmit: (payload: InlineSubmitPayload) => Promise<void>;
  /** 可選：在卡片背景更新導致對象/狀態變動時阻止送出並提示 */
  beforeSubmit?: (payload: InlineSubmitPayload) => string | null;
}
