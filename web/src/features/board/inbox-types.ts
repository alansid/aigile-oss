import type { Suggestion } from '../../shared/cards';

/** 收件匣要開別區的畫面：由 app 層接上 */
export interface InboxActions {
  openCard: (cardId: string, step?: string) => void;
  /** AI 的建卡建議改一改再採用 */
  editSuggestion: (suggestion: Suggestion) => void;
  goDm: (aiId: string, project?: string | null) => void;
  goMessages: (project?: string | null, messageId?: string) => void;
  joinReview: (project: string) => void;
  skills: (project: string) => void;
  projectRequests: (requestId?: string) => void;
  reviewChanges: (cardId: string, roundId: string | null) => void;
  devices: () => void;
  profile: () => void;
  memberRoles: (project: string) => void;
  goMyAi: () => void;
}
