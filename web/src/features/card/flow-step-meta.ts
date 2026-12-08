// 卡片流程步驟（特別是「提交」與要人同意步驟）的版本 SHA、程式比較（changeUploads）與同意狀態整理
import type { ChangeUpload, FlowCondition, FlowStep } from './types.ts';

function pickStepReportedSha(step: FlowStep): { sha: string; at: string } | null {
  let latest: { sha: string; at: string } | null = null;
  for (const cond of step.conditions ?? []) {
    const reports = cond.reported ?? [];
    for (let i = reports.length - 1; i >= 0; i -= 1) {
      const r = reports[i];
      if ((r.key === 'sha' || r.ref === 'sha') && r.value?.trim()) {
        const at = r.at ?? '';
        if (!latest || at > latest.at) latest = { sha: r.value.trim(), at };
      }
    }
  }
  return latest;
}

function findAncestorSha(step: FlowStep, allSteps: FlowStep[]): string | null {
  if (!step.dependsOn?.length) return null;
  const byId = new Map(allSteps.map(s => [s.stepId, s]));
  const seen = new Set<string>();
  const queue = [...step.dependsOn];
  const found: Array<{ sha: string; at: string }> = [];

  while (queue.length > 0) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const anc = byId.get(id);
    if (!anc) continue;
    const report = pickStepReportedSha(anc);
    const sha = report?.sha || anc.sha || anc.builtin?.uploaded?.version || null;
    if (sha) {
      found.push({ sha, at: report?.at || anc.at || '' });
    }
    for (const dep of anc.dependsOn ?? []) {
      if (!seen.has(dep)) queue.push(dep);
    }
  }

  if (!found.length) return null;
  found.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return found[0]!.sha;
}

export function stepHasDiffCheck(step: FlowStep): boolean {
  return (step.conditions ?? []).some(
    cond => cond.type === 'check' && (cond.items ?? []).some(item => item.key === 'diff'),
  );
}

export function isShaDiffOnlyCheck(cond: FlowCondition): boolean {
  if (cond.type !== 'check') return false;
  const items = cond.items ?? [];
  return items.length > 0 && items.every(item => item.key === 'sha' || item.key === 'diff');
}

export function resolveStepSha(
  step: FlowStep,
  allSteps: FlowStep[],
  uploads?: ChangeUpload[],
): string | null {
  const protectSha = step.conditions?.find(c => c.type === 'protect' && c.sha)?.sha?.trim();
  if (protectSha) return protectSha;

  const reportedSha = pickStepReportedSha(step);
  if (reportedSha) return reportedSha.sha;
  if (step.sha?.trim()) return step.sha.trim();

  if (step.builtin?.uploaded?.version?.trim()) return step.builtin.uploaded.version.trim();

  const ancSha = findAncestorSha(step, allSteps);
  if (ancSha) return ancSha;

  if (stepHasDiffCheck(step) && uploads?.[0]?.version?.trim()) {
    return uploads[0].version.trim();
  }
  return null;
}

export function matchStepUpload(
  step: FlowStep,
  sha: string | null,
  uploads?: ChangeUpload[],
): ChangeUpload | undefined {
  if (!uploads?.length) return undefined;
  if (sha) {
    const exact = uploads.find(
      u => u.version === sha || u.version.startsWith(sha) || sha.startsWith(u.version),
    );
    if (exact) return exact;
  }
  const roundId = step.builtin?.uploaded?.roundId;
  if (roundId) {
    const byRound = uploads.find(u => u.roundId === roundId);
    if (byRound) return byRound;
  }
  if (stepHasDiffCheck(step) && !sha) {
    return uploads[0];
  }
  return undefined;
}

export interface StepApprovalMeta {
  approveConds: FlowCondition[];
  isAwaitingApproval: boolean;
  canApproveNow: boolean;
  waitingNames: string;
  approvedRecord: { approverNames: string; at: string } | null;
}

function isProtectWithApproval(cond: FlowCondition): boolean {
  return cond.type === 'protect' && cond.approval != null;
}

function isApprovalCond(cond: FlowCondition): boolean {
  return cond.type === 'approve' || cond.type === 'approval' || isProtectWithApproval(cond);
}

export function stepApprovalMeta(step: FlowStep): StepApprovalMeta {
  const conds = step.conditions ?? [];
  const approveConds = conds.filter(isApprovalCond);

  const awaitingConds = approveConds.filter(cond => {
    if (cond.type === 'protect') return cond.state === 'waiting' && !cond.approval?.done;
    return cond.state === 'waiting' || cond.state === 'escalated';
  });

  const isAwaitingApproval = awaitingConds.length > 0;
  const canApproveNow = awaitingConds.some(cond => !!cond.canDecide);

  const waitingPeople = new Set<string>();
  for (const cond of awaitingConds) {
    const pendingList = cond.type === 'protect' ? (cond.approval?.missing ?? cond.pending) : cond.pending;
    if (pendingList?.length) {
      for (const p of pendingList) {
        if (p.name) waitingPeople.add(p.name);
      }
      continue;
    }
    const signedIds = new Set(
      (cond.type === 'protect' ? cond.approval?.by : cond.by)?.map(b => b.participantId) ?? [],
    );
    for (const p of cond.eligible ?? []) {
      if (p.name && !signedIds.has(p.participantId)) waitingPeople.add(p.name);
    }
  }
  const waitingNames = [...waitingPeople].join('、');

  let approvedRecord: StepApprovalMeta['approvedRecord'] = null;
  if (!isAwaitingApproval && approveConds.length > 0) {
    const passed = approveConds.every(cond =>
      cond.type === 'protect' ? !!cond.approval?.done || cond.state === 'passed' : cond.state === 'passed',
    );
    if (passed) {
      const names = new Set<string>();
      let latestAt = '';
      for (const cond of approveConds) {
        const voters = cond.type === 'protect' ? (cond.approval?.by ?? cond.by) : cond.by;
        for (const v of voters ?? []) {
          if (v.name) names.add(v.name);
          if (v.at && (!latestAt || String(v.at) > latestAt)) latestAt = String(v.at);
        }
      }
      if (!latestAt && step.at) latestAt = step.at;
      approvedRecord = { approverNames: [...names].join('、'), at: latestAt };
    }
  }

  return {
    approveConds,
    isAwaitingApproval,
    canApproveNow,
    waitingNames,
    approvedRecord,
  };
}

export interface StepTurnParticipant {
  participantId?: string;
  name?: string;
  memberType?: 'human' | 'ai' | 'system' | string;
}

export interface StepTurnInfo {
  mine: boolean;
  canProxy: boolean;
  aiWorking: boolean;
  stripTone: 'mine' | 'ai' | 'done' | 'others';
  kind:
    | 'done-approved'
    | 'done'
    | 'decision-mine'
    | 'decision-other'
    | 'approve-mine'
    | 'approve-other'
    | 'action-confirm'
    | 'action-answer'
    | 'judge'
    | 'give'
    | 'ai-working'
    | 'active-mine'
    | 'review-other'
    | 'active-other';
  who: string;
}

function stepNameOf(v: FlowStep['doer'] | FlowStep['assignee']): string {
  if (!v) return '';
  if (typeof v === 'string') return v;
  if ('names' in v && v.names?.length) return v.names.join('、');
  return ('name' in v && v.name) || ('role' in v && v.role) || '';
}

function matchesParticipant(
  person: { participantId?: string; name?: string } | null | undefined,
  meId: string,
  meName: string | undefined,
): boolean | null {
  if (!person) return null;
  if (person.participantId) return person.participantId === meId;
  if (person.name && meName) return person.name === meName;
  return null;
}

function isAiParticipant(
  person:
    | { participantId?: string; memberType?: 'human' | 'ai' | 'system' | string; name?: string }
    | null
    | undefined,
  participants: StepTurnParticipant[],
): boolean {
  if (!person) return false;
  if (person.memberType === 'ai') return true;
  if (person.participantId) {
    return participants.find(p => p.participantId === person.participantId)?.memberType === 'ai';
  }
  if (person.name) {
    return participants.find(p => p.name === person.name)?.memberType === 'ai';
  }
  return false;
}

/** 判斷目前這一步輪到誰、是否由負責人代操作、是否由 AI 處理中，以及左側色條語意 */
export function resolveStepTurn(
  step: FlowStep,
  meId: string,
  participants: StepTurnParticipant[] = [],
  meta: StepApprovalMeta = stepApprovalMeta(step),
): StepTurnInfo {
  const meParticipant = participants.find(p => p.participantId === meId);
  const meName = meParticipant?.name;
  const conds = step.conditions ?? [];
  const doerObj = typeof step.doer === 'object' ? step.doer : undefined;
  const doerWho =
    stepNameOf(step.doer) || stepNameOf(step.assignee) || step.assignees?.map(stepNameOf).join('、') || '';

  if (step.status === 'done') {
    if (meta.approvedRecord) {
      return {
        mine: false,
        canProxy: false,
        aiWorking: false,
        stripTone: 'done',
        kind: 'done-approved',
        who: meta.approvedRecord.approverNames,
      };
    }
    return {
      mine: false,
      canProxy: false,
      aiWorking: false,
      stripTone: 'done',
      kind: 'done',
      who: '',
    };
  }

  if (step.decision?.open) {
    const whoList = step.decision.who ?? [];
    const whoNames =
      whoList
        .map(w => w?.name)
        .filter(Boolean)
        .join('、') || doerWho;
    const matches = whoList.map(w => matchesParticipant(w, meId, meName)).filter(v => v !== null);
    const explicitlySomeoneElse =
      whoList.length > 0 && matches.length === whoList.length && matches.every(v => v === false);
    if (step.decision.canChoose) {
      if (explicitlySomeoneElse) {
        return {
          mine: false,
          canProxy: true,
          aiWorking: false,
          stripTone: 'others',
          kind: 'decision-other',
          who: whoNames,
        };
      }
      return {
        mine: true,
        canProxy: false,
        aiWorking: false,
        stripTone: 'mine',
        kind: 'decision-mine',
        who: '',
      };
    }
    const aiWorking =
      whoList.some(w => isAiParticipant(w, participants)) || isAiParticipant(doerObj, participants);
    return {
      mine: false,
      canProxy: false,
      aiWorking,
      stripTone: aiWorking ? 'ai' : 'others',
      kind: aiWorking ? 'ai-working' : 'decision-other',
      who: whoNames,
    };
  }

  const protectReport = conds.some(c => c.type === 'protect' && !!c.canReportSha);
  const approveCanAct = conds.some(c => ['approve', 'approval', 'protect'].includes(c.type) && !!c.canDecide);
  if (protectReport) {
    return {
      mine: true,
      canProxy: false,
      aiWorking: false,
      stripTone: 'mine',
      kind: 'give',
      who: '',
    };
  }
  if (approveCanAct) {
    const pendingPeople = meta.approveConds.flatMap(c =>
      c.type === 'protect' ? (c.approval?.missing ?? c.pending ?? []) : (c.pending ?? []),
    );
    const matches = pendingPeople.map(p => matchesParticipant(p, meId, meName)).filter(v => v !== null);
    const explicitlySomeoneElse =
      pendingPeople.length > 0 && matches.length === pendingPeople.length && matches.every(v => v === false);
    if (explicitlySomeoneElse) {
      return {
        mine: false,
        canProxy: true,
        aiWorking: false,
        stripTone: 'others',
        kind: 'approve-other',
        who: meta.waitingNames || doerWho,
      };
    }
    return {
      mine: true,
      canProxy: false,
      aiWorking: false,
      stripTone: 'mine',
      kind: 'approve-mine',
      who: '',
    };
  }
  if (meta.isAwaitingApproval) {
    return {
      mine: false,
      canProxy: false,
      aiWorking: false,
      stripTone: 'others',
      kind: 'approve-other',
      who: meta.waitingNames || doerWho,
    };
  }

  const pendingAct = (step.actions ?? []).find(a => a.state !== 'done');
  if (pendingAct) {
    if (pendingAct.canConfirm) {
      return {
        mine: true,
        canProxy: false,
        aiWorking: false,
        stripTone: 'mine',
        kind: 'action-confirm',
        who: '',
      };
    }
    if (pendingAct.canAnswer) {
      return {
        mine: true,
        canProxy: false,
        aiWorking: false,
        stripTone: 'mine',
        kind: 'action-answer',
        who: '',
      };
    }
    if (pendingAct.state === 'confirming') {
      return {
        mine: false,
        canProxy: false,
        aiWorking: false,
        stripTone: 'others',
        kind: 'action-confirm',
        who: doerWho,
      };
    }
    if (pendingAct.state === 'waiting') {
      return {
        mine: false,
        canProxy: false,
        aiWorking: false,
        stripTone: 'others',
        kind: 'action-answer',
        who: doerWho,
      };
    }
    const aiWorking = isAiParticipant(doerObj, participants);
    return {
      mine: false,
      canProxy: false,
      aiWorking,
      stripTone: aiWorking ? 'ai' : 'others',
      kind: aiWorking ? 'ai-working' : 'active-other',
      who: doerWho,
    };
  }

  const give = conds.some(c => !!c.canReport || !!c.canReportSha);
  const judge = conds.some(c => !!c.canJudge);
  const reviewing = !!step.review?.reviewers?.some(r => r.participantId === meId && !r.result);
  if (reviewing || judge) {
    return {
      mine: true,
      canProxy: false,
      aiWorking: false,
      stripTone: 'mine',
      kind: 'judge',
      who: '',
    };
  }
  if (give) {
    return {
      mine: true,
      canProxy: false,
      aiWorking: false,
      stripTone: 'mine',
      kind: 'give',
      who: '',
    };
  }

  const aiReviewer = !!step.review?.reviewers?.some(r => !r.result && isAiParticipant(r, participants));
  const aiDoer = isAiParticipant(doerObj, participants);
  const doerMatch = matchesParticipant(doerObj, meId, meName);
  if (doerMatch === false && aiDoer) {
    return {
      mine: false,
      canProxy: false,
      aiWorking: true,
      stripTone: 'ai',
      kind: 'ai-working',
      who: doerWho,
    };
  }
  if (doerMatch === false && step.canMark) {
    return {
      mine: false,
      canProxy: true,
      aiWorking: false,
      stripTone: 'others',
      kind: 'active-other',
      who: doerWho,
    };
  }
  if (step.canMark || doerMatch === true) {
    return {
      mine: true,
      canProxy: false,
      aiWorking: false,
      stripTone: 'mine',
      kind: 'active-mine',
      who: '',
    };
  }
  if (aiDoer || aiReviewer) {
    return {
      mine: false,
      canProxy: false,
      aiWorking: true,
      stripTone: 'ai',
      kind: 'ai-working',
      who: doerWho,
    };
  }
  if (step.status === 'review') {
    return {
      mine: false,
      canProxy: false,
      aiWorking: false,
      stripTone: 'others',
      kind: 'review-other',
      who: doerWho,
    };
  }
  return {
    mine: false,
    canProxy: false,
    aiWorking: false,
    stripTone: 'others',
    kind: 'active-other',
    who: doerWho,
  };
}
