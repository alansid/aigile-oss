// 流程編輯器流程圖佈局（對應舊版 public/flow-tree.js）：平行、決策點分支、退回連線與 AI 提案草稿轉換
import type { WorkflowStepConfig } from './types.ts';

export interface DiagramEdge {
  id: string;
  opt: string | null;
}

export interface DiagramBranch {
  id: string;
  label: string;
  end: boolean;
  seq: DiagramItem[];
  exits: DiagramEdge[];
}

export interface DiagramDecisionNode {
  kind: 'decision';
  step: WorkflowStepConfig;
  opts: DiagramBranch[];
}

export interface DiagramStepNode {
  kind: 'step';
  step: WorkflowStepConfig;
}

export interface DiagramParallelBlock {
  kind: 'parallel';
  lanes: DiagramItem[][];
}

export type DiagramItem = DiagramStepNode | DiagramDecisionNode | DiagramParallelBlock;

export interface DiagramLayout {
  root: DiagramItem[] | null;
  orderedSteps: WorkflowStepConfig[];
  incomingEdges: Map<string, DiagramEdge[]>;
  columns: WorkflowStepConfig[][];
}

function edgeKey(e: DiagramEdge): string {
  return `${e.id}\u0001${e.opt ?? ''}`;
}

function sameEdgeSet(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every(x => b.includes(x));
}

export function stepEdges(step: WorkflowStepConfig): DiagramEdge[] {
  const deps = step.dependsOn ?? [];
  const via = step.via;
  return deps.flatMap((depId): DiagramEdge[] => {
    const opts = via?.[depId];
    return opts?.length ? opts.map(opt => ({ id: depId, opt })) : [{ id: depId, opt: null }];
  });
}

export function ancestorIds(steps: WorkflowStepConfig[], id: string): Set<string> {
  const byId = new Map(steps.map(s => [s.id, s]));
  const out = new Set<string>();
  const walk = (curId: string) => {
    const cur = byId.get(curId);
    if (!cur) return;
    for (const e of stepEdges(cur)) {
      if (byId.has(e.id) && !out.has(e.id)) {
        out.add(e.id);
        walk(e.id);
      }
    }
  };
  walk(id);
  return out;
}

export function directEdges(steps: WorkflowStepConfig[], step: WorkflowStepConfig): DiagramEdge[] {
  const idSet = new Set(steps.map(s => s.id));
  const list = stepEdges(step).filter(e => idSet.has(e.id));
  return list.filter(
    e =>
      e.opt !== null ||
      !list.some(other => other !== e && other.id !== e.id && ancestorIds(steps, other.id).has(e.id)),
  );
}

function normalizeSeq(seq: DiagramItem[]): DiagramItem[] {
  for (let i = 0; i < seq.length; i += 1) {
    const item = seq[i]!;
    if (item.kind === 'parallel') {
      item.lanes.forEach(lane => normalizeSeq(lane));
      item.lanes = item.lanes.filter(lane => lane.length > 0);
      if (item.lanes.length < 2) {
        seq.splice(i, 1, ...(item.lanes[0] ?? []));
        i -= 1;
      }
    } else if (item.kind === 'decision') {
      item.opts.forEach(o => normalizeSeq(o.seq));
    }
  }
  return seq;
}

function fallbackColumns(steps: WorkflowStepConfig[]): WorkflowStepConfig[][] {
  const byId = new Map(steps.map(s => [s.id, s]));
  const memo = new Map<string, number>();
  const depth = (id: string, seen: Set<string>): number => {
    if (memo.has(id)) return memo.get(id)!;
    if (seen.has(id)) return 0;
    const step = byId.get(id);
    if (!step) return 0;
    const nextSeen = new Set(seen);
    nextSeen.add(id);
    let maxParent = -1;
    for (const e of stepEdges(step)) {
      if (byId.has(e.id)) {
        maxParent = Math.max(maxParent, depth(e.id, nextSeen));
      }
    }
    const d = maxParent + 1;
    memo.set(id, d);
    return d;
  };
  const cols: WorkflowStepConfig[][] = [];
  for (const s of steps) {
    const col = depth(s.id, new Set());
    if (!cols[col]) cols[col] = [];
    cols[col]!.push(s);
  }
  return cols;
}

export function buildDiagramLayout(steps: WorkflowStepConfig[]): DiagramLayout {
  const need = new Map(steps.map(s => [s.id, directEdges(steps, s).map(edgeKey)]));
  const remaining = new Set(steps.map(s => s.id));
  const decisionBranches = new Map<string, DiagramBranch[]>();

  for (const s of steps) {
    if (s.kind === 'decision' && s.decision?.options?.length) {
      decisionBranches.set(
        s.id,
        s.decision.options.map(o => ({
          id: o.id,
          label: o.label,
          end: !!o.end,
          seq: [],
          exits: [],
        })),
      );
    }
  }

  const heads = (entry: string[]) =>
    steps.filter(s => remaining.has(s.id) && sameEdgeSet(need.get(s.id) ?? [], entry));

  const run = (
    entry: string[] | null,
    first?: WorkflowStepConfig,
  ): { seq: DiagramItem[]; exits: string[] | null } => {
    const seq: DiagramItem[] = [];
    for (;;) {
      const hs = first ? [first] : entry ? heads(entry) : [];
      first = undefined;
      if (hs.length === 0) return { seq, exits: entry };
      hs.forEach(h => remaining.delete(h.id));
      if (hs.length === 1) {
        const s = hs[0]!;
        const branches = decisionBranches.get(s.id);
        if (branches) {
          seq.push({ kind: 'decision', step: s, opts: branches });
          const nextEntry: string[] = [];
          for (const branch of branches) {
            const sub = run([edgeKey({ id: s.id, opt: branch.id })]);
            branch.seq = sub.seq;
            if (!branch.end && sub.exits) nextEntry.push(...sub.exits);
          }
          entry = nextEntry.length ? nextEntry : null;
        } else {
          seq.push({ kind: 'step', step: s });
          entry = [edgeKey({ id: s.id, opt: null })];
        }
      } else {
        const lanes = hs.map(h => run(null, h));
        seq.push({ kind: 'parallel', lanes: lanes.map(l => l.seq) });
        entry = lanes.some(l => l.exits === null) ? null : lanes.flatMap(l => l.exits ?? []);
      }
      if (!entry) return { seq, exits: null };
    }
  };

  const rootSeq = run([]).seq;
  const columns = fallbackColumns(steps);
  if (remaining.size > 0) {
    const incomingEdges = new Map<string, DiagramEdge[]>();
    for (const s of steps) incomingEdges.set(s.id, directEdges(steps, s));
    return { root: null, orderedSteps: steps, incomingEdges, columns };
  }

  const orderedSteps: WorkflowStepConfig[] = [];
  const incomingEdges = new Map<string, DiagramEdge[]>();
  const walkLayout = (seq: DiagramItem[], entry: DiagramEdge[], inPar: boolean): DiagramEdge[] => {
    for (const item of seq) {
      if (item.kind === 'parallel') {
        const branchEntry = entry;
        entry = item.lanes.flatMap(lane => walkLayout(lane, branchEntry, true));
        continue;
      }
      orderedSteps.push(item.step);
      incomingEdges.set(item.step.id, entry);
      if (item.kind === 'decision') {
        const nextExits: DiagramEdge[] = [];
        for (const opt of item.opts) {
          if (inPar) opt.end = false;
          opt.exits = walkLayout(opt.seq, [{ id: item.step.id, opt: opt.id }], inPar);
          if (!opt.end) nextExits.push(...opt.exits);
        }
        entry = nextExits;
      } else {
        entry = [{ id: item.step.id, opt: null }];
      }
    }
    return entry;
  };

  const root = normalizeSeq(rootSeq);
  walkLayout(root, [], false);
  return { root, orderedSteps, incomingEdges, columns };
}

export interface BackEdgeInfo {
  fromId: string;
  toId: string;
  fromName: string;
  toName: string;
}

/** 找出每個步驟的「不同意退回目標」（來自步驟規則 text.lines 的「不同意就退回 ...」或後端條件） */
export function extractBackEdges(steps: WorkflowStepConfig[]): BackEdgeInfo[] {
  const byName = new Map(steps.map(s => [s.name, s]));
  const out: BackEdgeInfo[] = [];

  for (const step of steps) {
    const lines = step.text?.lines ?? [];
    const backLine = lines.find(l => /不同意就退回|退回\s|If rejected, back to/i.test(l.text));
    if (!backLine) continue;

    const ancs = ancestorIds(steps, step.id);
    let targetId: string | null = null;
    if (/前一步|previous step/i.test(backLine.text)) {
      const deps = directEdges(steps, step);
      targetId = deps[0]?.id ?? null;
    } else {
      for (const [name, cand] of byName.entries()) {
        if (cand.id !== step.id && ancs.has(cand.id) && backLine.text.includes(name)) {
          targetId = cand.id;
          break;
        }
      }
    }
    if (targetId && ancs.has(targetId)) {
      const target = steps.find(s => s.id === targetId);
      if (target) {
        out.push({ fromId: step.id, toId: targetId, fromName: step.name, toName: target.name });
      }
    }
  }
  return out;
}

export function stepBriefSummary(step: WorkflowStepConfig, en: boolean): string[] {
  const lines = (step.text?.lines ?? []).map(l => l.text);
  const parts: string[] = [];
  const ioLine = lines.find(t => /^要交\s/.test(t));
  if (ioLine) {
    const count = ioLine
      .replace(/^要交\s*/, '')
      .split(/[、，,]/)
      .filter(v => v.trim()).length;
    if (count > 0) parts.push(en ? `Give ${count}` : `交 ${count}`);
  }
  if (step.review) {
    parts.push(en ? `Review ${step.review.need}` : `審 ${step.review.need}`);
  }
  return parts;
}

export function stepHasApprovalLock(step: WorkflowStepConfig): boolean {
  if (step.approval?.required) return true;
  return (step.text?.lines ?? []).some(l => /同意/.test(l.text));
}

export function mergeAiProposalSteps(
  proposalSteps: WorkflowStepConfig[],
  mode: 'replace' | 'append',
  currentSteps: WorkflowStepConfig[],
): WorkflowStepConfig[] {
  const normalized = proposalSteps.map(s => ({
    ...s,
    dependsOn: [...(s.dependsOn ?? [])],
    version: s.version ?? 2,
    approval: s.approval ?? { required: false, count: 1, eligibleIds: [], allowAuthor: false },
  }));
  if (mode === 'replace' || currentSteps.length === 0) return normalized;

  const depended = new Set(currentSteps.flatMap(s => s.dependsOn ?? []));
  const ends = currentSteps.filter(s => !depended.has(s.id)).map(s => s.id);
  const appended = normalized.map(s =>
    s.dependsOn.length === 0 && ends.length > 0 ? { ...s, dependsOn: [...ends] } : s,
  );
  return [...currentSteps, ...appended];
}
