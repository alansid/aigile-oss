// 伺服器與瀏覽器共用的 public/flow-*.js 純函式型別宣告（不改寫原檔）

export interface FlowTextLine {
  id: string;
  text: string;
  refs?: Array<{ label: string; kind: string; id?: string }>;
  as?: string;
  judge?: Record<string, unknown> | null;
}

export interface FlowTextContext {
  people: Array<{ id: string; name: string; kind: 'human' | 'ai' }>;
  roles: Array<{ id: string; name: string; humans?: number; ais?: number }>;
  steps: Array<{ id: string; name: string }>;
  stepId?: string;
  action?: string;
}

export interface FlowTextApi {
  parse: (
    lines: FlowTextLine[],
    ctx: FlowTextContext,
  ) => {
    assignees: Array<{ kind: string; id?: string }>;
    when: string;
    spans: Array<{ lineId: string; kind: string }>;
    problems: Array<{ lineId: string; code: string; message?: string }>;
    skills: Array<{ name: string; version?: number }>;
  };
  toText: (
    raw: Record<string, unknown>,
    ctx: FlowTextContext,
    uid: () => string,
  ) => { lines: FlowTextLine[]; rest: unknown[] };
  compile: (parsed: unknown) => Record<string, unknown>;
  describe: (
    parsed: unknown,
    ctx: FlowTextContext,
  ) => {
    who: string;
    when: string;
    rules: string[];
    checks: Array<{ text: string; judge: string }>;
    trouble: string[];
  };
}

export interface FlowTreeApi {
  ancestors: <T extends { id: string }>(
    steps: T[],
    edgesOf: (step: T) => Array<{ id: string; opt: string | null }>,
    id: string,
  ) => Set<string>;
  direct: <T extends { id: string }>(
    steps: T[],
    edgesOf: (step: T) => Array<{ id: string; opt: string | null }>,
    step: T,
  ) => Array<{ id: string; opt: string | null }>;
}

declare global {
  interface Window {
    AigileFlowText?: FlowTextApi;
    AigileFlowRules?: Record<string, unknown>;
    AigileFlowTree?: FlowTreeApi;
    AigileFlowRun?: Record<string, unknown>;
  }
}
