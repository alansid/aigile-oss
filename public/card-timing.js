(() => {
  const time = value => {
    if (typeof value !== 'string' && typeof value !== 'number') return null;
    const at = typeof value === 'number' ? value : Date.parse(value);
    return Number.isFinite(at) ? at : null;
  };
  const closed = new Set(['已完成', '已封存']);
  const releaseActions = new Set(['integrate', 'pushMain', 'migrate', 'deploy']);
  const completed = step => step?.status === 'done' && time(step.at) !== null;
  const claimLog = row => row.via === '認領' && time(row.at) !== null;
  const ordered = rows => rows.filter(row => time(row.at) !== null).sort((a, b) => time(a.at) - time(b.at));
  const stateChange = /^狀態\s+[^\n→]+\s+→\s+([^（，\n]+)/;
  const returnLog = /^(?:流程「[^」]+」.*(?:退回到|退回重做)|驗收退回|退回\s)/;
  const shaReport = /^流程「([^」]+)」回報 (?:[^、]+、)*sha [\da-f]{7}\b/;

  const pair = (id, from, to, live = false, intervals = null) => {
    const valid = from !== null && to !== null && to >= from;
    return { id, from, to, ms: valid ? (intervals ? intervals.reduce((n, span) => n + span.to - span.from, 0) : to - from) : null, live,
      spans: valid ? intervals || [{ from, to }] : [] };
  };

  function waitingSpans(card, log, end, now) {
    const spans = [];
    let from = null, seen = card.status === '待確認';
    for (const row of log) {
      const transition = returnLog.test(row.text || '') ? row.text.match(/（(狀態 [^）]+)）/)?.[1] : null;
      const to = stateChange.exec(transition || row.text || '')?.[1]?.trim();
      if (!to) continue;
      if (to === '待確認') {
        from ??= time(row.at);
        seen = true;
      }
      else if (from !== null) {
        spans.push({ from, to: time(row.at) });
        from = null;
      }
    }
    if (from !== null && end === null && card.status === '待確認') spans.push({ from, to: now, live: true });
    return { spans, seen };
  }

  function cardTiming(card, now = Date.now()) {
    const log = ordered(card.log || []), steps = card.workflow?.steps || card.steps || [];
    const created = time(card.createdAt), done = time(card.doneAt ?? card.done?.at), verified = time(card.verifiedAt ?? card.verified?.at);
    const claim = time(log.find(claimLog)?.at);
    const active = !closed.has(card.status);
    const marks = steps.filter(completed);
    const markTimes = list => list.map(step => time(step.at));
    const submitSteps = steps.filter(step => step.action === 'commit' && !['skipped', 'notRun'].includes(step.status));
    const reports = log.filter(row => {
      const name = shaReport.exec(row.text || '')?.[1];
      return name && submitSteps.some(step => step.name === name);
    });
    const submitMarks = reports.length ? reports.map(row => time(row.at)) : markTimes(marks.filter(step => step.action === 'commit'));
    const submit = submitMarks.length ? Math.max(...submitMarks) : null;
    const acceptMarks = markTimes(marks.filter(step => step.completion === 'acceptancePassed' || step.action === 'review'));
    const accepted = verified ?? (acceptMarks.length ? Math.max(...acceptMarks) : null);
    const releaseMarks = markTimes(marks.filter(step => releaseActions.has(step.action) || ['testsPassed', 'releaseVerified'].includes(step.completion)));
    const released = releaseMarks.length ? Math.max(...releaseMarks) : null;

    const phases = [pair('claim', created, claim ?? (card.status === '待處理' ? now : null), claim === null && card.status === '待處理')];
    const currentStep = card.workflow?.next?.[0]?.stepId ?? card.currentStepId;
    const inDevelopment = active && claim !== null && submit === null && card.status === '進行中' && !releaseMarks.length && !acceptMarks.length
      && (!steps.length || steps.some(step => (step.stepId ?? step.id) === currentStep && ['develop', 'commit'].includes(step.action)));
    if (claim !== null || submit !== null || steps.some(step => ['commit', 'develop'].includes(step.action) && !['notRun', 'skipped'].includes(step.status))) {
      phases.push(pair('submit', claim, submit ?? (inDevelopment ? now : null), inDevelopment));
    }
    const waiting = waitingSpans(card, log, done, now);
    if (waiting.seen) {
      phases.push(pair('approval', waiting.spans[0]?.from ?? null, waiting.spans.at(-1)?.to ?? null, !!waiting.spans.at(-1)?.live, waiting.spans));
    }
    const hasAcceptance = accepted !== null || steps.some(step => step.status !== 'notRun' && (step.action === 'review' || step.completion === 'acceptancePassed'));
    if (hasAcceptance) {
      const inReview = active && submit !== null && accepted === null && card.status === '待驗收';
      phases.push(pair('acceptance', submit, accepted ?? (inReview ? now : null), inReview));
    }
    if (released !== null || steps.some(step => !['notRun', 'skipped'].includes(step.status) &&
        (releaseActions.has(step.action) || ['testsPassed', 'releaseVerified'].includes(step.completion)))) {
      phases.push(pair('release', hasAcceptance ? accepted : submit, released));
    }
    const returned = log.filter(row => returnLog.test(row.text || '')).map(row => ({ at: row.at, reason: row.text }));
    const last = done ?? (active ? now : null);
    const elapsed = pair('total', created, last, active);
    return { phases, returned, elapsed, incomplete: phases.some(phase => phase.ms === null) || elapsed.ms === null };
  }

  function aggregate(cards, completeOnly = false) {
    const groups = new Map();
    for (const card of cards) for (const phase of [...card.timing.phases, card.timing.elapsed]) {
      if ((completeOnly && card.timing.incomplete) || phase.ms === null || phase.live) continue;
      if (!groups.has(phase.id)) groups.set(phase.id, []);
      groups.get(phase.id).push(phase.ms);
    }
    const stages = [...groups].map(([id, values]) => {
      const sorted = [...values].sort((a, b) => a - b), count = sorted.length;
      const median = (sorted[Math.floor((count - 1) / 2)] + sorted[Math.floor(count / 2)]) / 2;
      const min = sorted[0], max = sorted.at(-1);
      const bins = [0, 0, 0, 0, 0];
      for (const value of sorted) bins[min === max ? 2 : Math.min(4, Math.floor((value - min) / (max - min) * 5))]++;
      return { id, count, median, min, max, bins };
    });
    return {
      count: cards.length, completed: cards.filter(card => closed.has(card.status)).length,
      incomplete: cards.filter(card => card.timing.incomplete).length, returns: cards.reduce((sum, card) => sum + card.timing.returned.length, 0),
      returnedCards: cards.filter(card => card.timing.returned.length).length, stages,
    };
  }

  function concurrency(intervals) {
    const events = intervals.flatMap(({ from, to }) => to > from ? [{ at: from, delta: 1 }, { at: to, delta: -1 }] : []);
    events.sort((a, b) => a.at - b.at || a.delta - b.delta);
    let busy = 0, max = 0, weighted = 0, occupied = 0;
    for (const [i, event] of events.entries()) {
      const length = i ? event.at - events[i - 1].at : 0;
      if (busy) occupied += length;
      weighted += busy * length;
      busy += event.delta;
      max = Math.max(max, busy);
    }
    return { max, average: occupied ? weighted / occupied : null };
  }

  globalThis.AigileCardTiming = { cardTiming, aggregate, concurrency, time, closed };
})();
