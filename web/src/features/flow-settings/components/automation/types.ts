// 連線與腳本的伺服器回應（GET /api/projects/:id/flow-ext、/deliveries）
export type AuthType = 'none' | 'bearer' | 'basic' | 'header' | 'hmac';
export type ConnKind = 'notify' | 'act' | 'any';
export type SendEvent = 'start' | 'done' | 'back' | 'stuck';

export interface PayloadBody {
  mode: 'fields' | 'text' | 'json';
  fields?: string[];
  text?: string;
}

export interface StepEvent {
  flow?: string;
  step: string;
  ev: SendEvent;
}

export interface ConnTemplate {
  id: string;
  name: string;
  url?: string;
  auth: AuthType | 'any';
  header?: string;
  body: PayloadBody;
  revision?: number;
  kind?: ConnKind;
  allowBodyEdit?: boolean;
}

export interface FlowTemplate extends ConnTemplate {
  scope: 'builtin' | 'platform' | 'project';
  kind: ConnKind;
  host?: string;
  slots?: string[];
  usedBy?: Array<{ id: string; name: string }>;
}

/** 一般成員只有名稱、類型、什麼時候用、狀態；其餘欄位只給能管理的人 */
export interface FlowConnection {
  id: string;
  name: string;
  kind?: ConnKind;
  events?: StepEvent[];
  subscriptions?: string[];
  enabled?: boolean;
  status?: { state: 'new' | 'ok' | 'fail'; at?: string; today?: number; error?: string };
  insecure?: boolean;
  host?: string;
  urlHint?: string;
  method?: string;
  auth?: { type: AuthType; user?: string; header?: string; hasSecret?: boolean; last4?: string };
  headers?: Array<{ name: string }>;
  body?: PayloadBody;
  cardTypes?: string[];
  retry?: number;
  timeoutSec?: number;
  autoPause?: boolean;
  paused?: { by?: string; at?: string; auto?: boolean };
  template?: ConnTemplate;
  templateUpdated?: boolean;
}

export interface FlowScript {
  id: string;
  name: string;
  launcherName?: string;
  ownerName?: string;
  online?: boolean;
  lastSeenAt?: number | string;
}

export interface FailTo {
  kind: 'person' | 'group' | 'conn';
  id?: string;
}

export interface FlowAutomationResponse {
  on: boolean;
  sendTitle: boolean;
  failTo: FailTo | null;
  canManage: boolean;
  connections: FlowConnection[];
  scripts: FlowScript[];
  templates?: FlowTemplate[];
  projectEvents?: Record<string, unknown>;
  cardTypes?: string[];
  created?: string;
}

export interface SentRequest {
  method?: string;
  url?: string;
  headers?: Record<string, string>;
  body?: unknown;
}

export interface TestResult {
  ok: boolean;
  status?: number | string;
  ms?: number;
  error?: string;
  request?: SentRequest;
  kind?: string;
  templateTest?: string;
}

export interface DeliveryItem {
  id: string;
  state: 'ok' | 'failed' | 'queued' | 'sending';
  card?: string;
  at: string;
  kind?: string;
  event?: string;
  name?: string;
  tries?: number;
  canReplay?: boolean;
}

export interface DeliveryDetail extends DeliveryItem {
  request?: SentRequest | null;
  response?: string;
  status?: number | string;
  ms?: number;
  error?: string;
}

/** 流程裡用得到的部分 */
export interface UsageFlow {
  id: string;
  name: string;
  steps: Array<{
    id: string;
    name: string;
    kind?: string;
    version?: number;
    hooks?: Array<{ ev: string; to?: { kind: string; id?: string } }>;
    auto?: { type: string; conn?: string } | null;
  }>;
}
