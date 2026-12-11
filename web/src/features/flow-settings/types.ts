// 流程設定（流程編輯器、自動化、連線與腳本、程式庫編輯）專用型別
import type { FlowTextLine } from './flow-text-line';

export interface FlowOwnerRef {
  kind: 'role' | 'person' | 'lead' | 'requester';
  id?: string;
}

export interface FlowReviewConfig {
  skipWhen: 'never' | 'notCode' | 'noUiChanges' | 'noDbChanges';
  who: 'any' | 'ai' | 'human' | 'roles' | 'members';
  need: number;
  needHuman?: boolean;
  differ?: 'any' | 'model' | 'vendor';
  roles?: string[];
  members?: string[];
}

export interface FlowStepDecisionConfig {
  who: FlowOwnerRef[];
  options: Array<{ id: string; label: string; end?: boolean }>;
}

export interface FlowStepAutoConfig {
  type: 'api' | 'script' | 'trigger';
  conn?: string;
  script?: string;
  reply?: 'status' | 'callback';
  retry?: number;
  timeoutMin?: number;
  fail?: FlowOwnerRef;
}

export type FlowHookEvent = 'start' | 'done' | 'back' | 'stuck';

export type FlowHookTarget =
  | { kind: 'conn'; id: string }
  | { kind: 'group' }
  | { kind: 'person'; id: string }
  | { kind: 'role'; id: string }
  | { kind: 'lead' };

export interface FlowStepHookConfig {
  id: string;
  ev: FlowHookEvent;
  to: FlowHookTarget;
}

export interface WorkflowSkillRef {
  name: string;
  version: number | null;
}

export interface WorkflowSkill extends Omit<WorkflowSkillRef, 'version'> {
  id: string;
  version: number;
  versions: number[];
  status: string;
  description: string;
  roles: string[];
  hasScripts?: boolean;
}

export interface WorkflowStepConfig {
  id: string;
  name: string;
  version?: number;
  kind?: 'step' | 'decision';
  action: string;
  scope?: 'card' | 'batch';
  dependsOn: string[];
  via?: Record<string, string[]>;
  assignee: FlowOwnerRef;
  assignees?: FlowOwnerRef[];
  completion?: string;
  completionText?: string;
  skipWhen?: string;
  skipText?: string;
  notes?: string;
  approval?: { required?: boolean; count?: number; eligibleIds?: string[]; allowAuthor?: boolean };
  review?: FlowReviewConfig | null;
  decision?: FlowStepDecisionConfig | null;
  auto?: FlowStepAutoConfig | null;
  hooks?: FlowStepHookConfig[];
  skills?: WorkflowSkillRef[];
  text?: { v?: number; lines: FlowTextLine[] };
}

export interface WorkflowAfterConfig {
  title?: string;
  titleIncludes?: string;
  type?: string;
  flowId?: string;
}

export interface WorkflowFlowConfig {
  id: string;
  name: string;
  emergency?: boolean;
  isDefault?: boolean;
  cardTypes: string[];
  steps: WorkflowStepConfig[];
  after?: WorkflowAfterConfig | null;
  editors?: string[];
}

export interface WorkflowRepoConfig {
  url: string;
  branch?: string;
  name?: string;
  primary?: boolean;
  canPushBranch?: boolean;
  diffSource?: 'git' | 'local' | 'none';
  allowContent?: boolean;
  visibility?: 'lines' | 'summary' | 'local';
}

export interface ProjectWorkflowConfig {
  mode: 'configured' | 'auto';
  revision?: number;
  flowV2?: boolean;
  typeDefaults?: Record<string, string | null>;
  flows: WorkflowFlowConfig[];
  repositories?: WorkflowRepoConfig[];
  canEditFlows?: string[];
  textContext?: { skills?: WorkflowSkill[] };
}

export type {
  FlowAutomationResponse,
  FlowConnection,
  FlowScript,
  FlowTemplate,
} from './components/automation/types';
