// 設定乙（團隊頁、成員與角色、加入申請、邀請、裝置、個人設定、技能庫與同步、AI 表單／雲端模型）專用型別

export interface TeamMemberStatus {
  participantId: string;
  name: string;
  shortCode?: string;
  memberType: 'human' | 'ai' | 'system';
  role?: string;
  roleKey?: string;
  ownerName?: string;
  intro?: string;
  ownerParticipantId?: string;
  isOnline?: boolean;
  standby?: boolean;
  stale?: boolean;
  disabled?: boolean;
  tokenExpired?: boolean;
  pendingCount?: number;
  /** AI 目前用的工具與它回報的模型（只放在詳情） */
  aiTool?: string | null;
  aiModel?: { model: string; via?: string; at: string } | null;
  aiState?: {
    currentTask?: { title?: string; stage?: string } | null;
    backlog?: Array<{ cardId?: string; title?: string; trigger?: string }>;
    updatedAt?: string | null;
  } | null;
  forceStop?: {
    state?: string;
    beats?: number;
    at?: string;
    byName?: string;
  } | null;
  wakesToday?: number;
  lastWakeAt?: string | null;
  oldestPendingAt?: string | null;
  tokenExpiresAt?: string | null;
  tokenExpiringSoon?: boolean;
  cloud?: boolean;
  avatar?: string | null;
  avatarImg?: string | number | null;
  projectRoles?: Record<string, string>;
  lastSeenAt?: string | null;
  createdAt?: string | null;
  projects?: string[];
  status?: {
    state?: 'working' | 'waiting' | 'blocked' | 'idle';
    cardId?: string | null;
    messageId?: string | null;
    title?: string | null;
    at?: string | null;
  } | null;
}

/** AI 超過時限還沒讀的 @ 訊息 */
export interface UnansweredMention {
  messageId: string;
  participantId: string;
  name: string;
  since: string;
}

export interface TeamStatusResponse {
  members: TeamMemberStatus[];
  unanswered?: UnansweredMention[];
}

export interface MemberIntro {
  id: string;
  name: string;
  kind: 'human' | 'ai';
  role: string;
  responsibility: string;
  canEdit?: boolean;
  updatedAt?: string;
  updatedBy?: string;
  updatedByOther?: boolean;
}

export interface JoinableProject {
  id: string;
  name: string;
  slug?: string;
  visibility?: 'open' | 'request';
  status?: 'pending' | null;
  memberCount?: number;
  leaderNames?: string[];
  lastRejected?: { reason: string; at?: string } | null;
}

export interface JoinRequestItem {
  id: string;
  participantId: string;
  name: string;
  project: string;
  projectName: string;
  role?: string;
  note?: string;
  createdAt: string;
  lastRejected?: { reason: string } | null;
}

export interface DeviceItem {
  id: string;
  label?: string;
  current?: boolean;
  lastUsedAt?: string;
  createdAt: string;
}

export interface InviteResult {
  url: string;
  invite: {
    id: string;
    name: string;
    role?: string;
    kind?: string;
    ttl: string;
    expiresAt: string;
    projects: string[];
  };
}

export interface SkillItem {
  skillId: string;
  name: string;
  description: string;
  project: string;
  version: number;
  status: 'published' | 'pending' | 'rejected' | 'removed';
  scripts?: number;
  canReview?: boolean;
  reviewNote?: string;
  uploadedAt: string;
  uploadedBy: { participantId: string; name: string };
  roleKeys?: string[];
  roles?: string[];
  aiIds?: string[];
  ais?: { name: string }[];
  kind?: string;
  pack?: { skills: number } | null;
  hasScripts?: boolean;
  template?: { name: string; version: number; outdated?: boolean } | null;
  install?: { target: number; installed: number; waitingOwner: number } | null;
  /** 平台共用：shared＝這個專案選用的引用；scope=platform＝共用區本身；usedBy＝幾個專案選用 */
  shared?: boolean;
  scope?: 'platform';
  usedBy?: number;
}

export interface SkillTemplateItem {
  name: string;
  title: string;
  description: string;
  text: string;
  version: number;
  icon?: string;
  category?: string;
  roles?: string[];
}

export interface SkillSyncItem {
  aiId: string;
  aiName: string;
  tool?: string | null;
  pendingCount: number;
  needsApprovalCount: number;
  skills: Array<{
    skillId: string;
    name: string;
    version: number;
    status: string;
    hasScripts?: boolean;
    approved?: boolean;
  }>;
}

export interface SkillsLibraryResponse {
  items: SkillItem[];
  shared?: { items: SkillItem[]; canUpload?: boolean; canManage?: boolean };
  projects: Array<{
    id: string;
    name: string;
    count: number;
    canUpload?: boolean;
    canManage?: boolean;
    roles?: { key: string; label: string }[];
    ais?: Array<{ participantId: string; name: string; projectCount: number; roleKey?: string }>;
  }>;
}

export interface RoleTemplateDef {
  key: string;
  role: string;
  duties: string;
  style: string;
  autonomy: string;
  mustConfirm: string;
  handoff: string;
  option?: string;
  suffix?: string;
  project?: string;
  status?: 'active' | 'disabled';
  inUse?: number;
  /** 內建角色的英文範本 */
  en?: Partial<
    Pick<
      RoleTemplateDef,
      'role' | 'duties' | 'style' | 'autonomy' | 'mustConfirm' | 'handoff' | 'option' | 'suffix'
    >
  >;
}

export interface CloudModelConfig {
  id: string;
  name: string;
  provider: string;
  model: string;
  apiBase?: string;
  hasKey?: boolean;
  enabled?: boolean;
}
