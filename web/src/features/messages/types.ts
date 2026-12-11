export interface MsgAuthor {
  participantId: string;
  name?: string;
  memberType?: 'human' | 'ai' | 'system';
  roleKey?: string;
}

export interface MsgRecipient {
  participantId: string;
  name?: string;
  ask?: boolean;
}

export interface MsgFile {
  fileId: string;
  name: string;
  size?: number;
  ext?: string;
  available?: boolean;
  downloadUrl?: string;
}

export interface MsgDoc {
  docId?: string;
  name: string;
  ext?: string;
  size?: number;
  available?: boolean;
  downloadUrl?: string;
}

export interface MsgItem {
  messageId: string;
  sequence?: number;
  project?: string;
  text?: string;
  author?: MsgAuthor;
  audience?: string;
  replyFrom?: string[];
  recipients?: MsgRecipient[];
  replyToMessageId?: string | null;
  cardId?: string | null;
  createdAt?: string;
  deletedAt?: string | null;
  canDelete?: boolean;
  canRestore?: boolean;
  resolution?: { state?: string; by?: { participantId?: string; name?: string }; at?: string } | null;
  file?: MsgFile | null;
  files?: MsgFile[];
  docs?: MsgDoc[];
  [key: string]: unknown;
}

export interface MsgFilter {
  time?: string;
  dateFrom?: string;
  dateTo?: string;
  scope: 'all' | 'mine' | 'related';
  myAiIds?: string[];
  tag: string;
  q: string;
}

export interface DmSummaryItem {
  aiId: string;
  fromMe?: boolean;
  fromSystem?: boolean;
  text: string;
  proposalPending?: boolean;
  createdAt?: string;
}

export interface DmMessage {
  dmId: string;
  from: { participantId: string; name?: string };
  text: string;
  createdAt: string;
  proposal?: { proposalId: string; status: string; forSelf?: boolean; expiresAt: string };
  roleProposal?: RoleProposal;
}

export type RpField = 'role' | 'key' | 'duties' | 'style' | 'autonomy' | 'mustConfirm' | 'handoff';

export interface RoleProposal {
  proposalId: string;
  project: string;
  projectName: string;
  status: 'pending' | 'created' | 'skipped' | 'expired';
  draft: Partial<Record<RpField, string>>;
  createdKey?: string | null;
  conflict?: string | null;
  canCreate?: boolean;
  expiresAt: string;
}
