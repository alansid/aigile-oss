export interface AuthMessage {
  messageId: string;
  sequence?: number;
  project?: string;
  text?: string;
  author?: { participantId: string; name?: string; roleKey?: string; memberType?: string };
  recipients?: { participantId: string; ask?: boolean }[];
  replyFrom?: string[];
  resolution?: unknown;
  approvals?: Approval[];
  replyToMessageId?: string | null;
  createdAt?: string;
  deletedAt?: string | null;
  file?: unknown;
}
export interface AuthMe {
  id: string;
  type: string;
  name: string;
}
export interface AuthAuthor {
  name: string;
  memberType: string;
  ownerParticipantId?: string;
  roleKey?: string;
}
/** 伺服器算的同意進度 */
export interface Approval {
  action: string;
  repoName?: string;
  sha?: string;
  have: number;
  need: number;
  done?: boolean;
  missing?: { name: string }[];
  notCounted?: { name: string }[];
  typedOkIgnored?: { replyId: string }[];
  earlyIgnored?: { replyId: string }[];
  shaMismatch?: { reported: string };
  batch?: { valid?: boolean; version?: string; currentVersion?: string };
}
type FlowStep = { cardId: string; stepName: string; stepId?: string | null; link?: string; text?: string };
/** 回覆後伺服器回的「算進卡片流程了沒」 */
export interface FlowNote {
  counted?: FlowStep[];
  recorded?: FlowStep[];
  notCounted?: FlowStep[];
}
