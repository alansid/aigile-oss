// PLAT-566：開了新版流程的卡，欄和那一句話由流程算（純函式，不碰資料庫）
// 吃 cardWorkflow 算好的 steps，吐「欄＋一句話的欄位」；句子由畫面照 kind 組，這裡不組字。人寫的字（檢查項目、原因）只當資料。
// 好幾步同時在等：卡住 → 超過次數 → 等人 → 有人在做 → AI 在判 → 還沒開始，取最前面那一句，more＝另外幾步
export const COLUMN = { upstream: '待確認', notStarted: '待處理', doing: '進行中', redo: '進行中', aiJudging: '進行中', tick: '待確認', approve: '待確認', overLimit: '待確認', missing: '受阻', external: '受阻', choose: '待確認', autoRunning: '進行中', autoFailed: '待確認', autoOffline: '受阻', held: '受阻', stopped: '受阻', done: '已完成' };
const RANK = { stopped: 0, missing: 0, external: 0, held: 0, autoOffline: 0, choose: 2, autoFailed: 1, autoRunning: 4, overLimit: 1, tick: 2, approve: 2, doing: 3, redo: 3, aiJudging: 4, notStarted: 5 };
const MAX_WAITS = 5;
const ids = list => [...new Set((list || []).map(x => (typeof x === 'string' ? x : x?.participantId)).filter(Boolean))];
const passed = x => x.state === 'passed' || x.state === 'released';
const parse = v => { try { return JSON.parse(v) || {}; } catch { return {}; } };
const cut = s => (s ? String(s).slice(0, 200) : null);

// 人直接結案：最後一次改走法（跳步／換流程）是結案那一筆；之後跳回去或換流程就不算了
export function closedByHand(events) {
  const e = (events || []).filter(x => ['jump', 'version', 'manualStatus'].includes(x.ev)).at(-1);
  const v = e?.ev === 'jump' ? parse(e.value) : null;
  return v?.dir === 'close' ? { result: v.result === 'dropped' ? 'dropped' : 'done', reason: e.reason || '', by: e.by_id, at: e.at, ...(v.childSelection ? { childSelection: v.childSelection } : {}) } : null;
}

// Manual status applies until a human wakes the assignee or changes the workflow path.
export function manualStatus(events) {
  const event = events.filter(e => ['manualStatus', 'manualWake', 'jump', 'version'].includes(e.ev)).at(-1);
  return event?.ev === 'manualStatus' ? { ...parse(event.value), seq: event.seq } : null;
}
export function afterManualClose(events) {
  if (closedByHand(events)) return events;
  const closes = new Set(events.filter(e => e.ev === 'jump' && parse(e.value).dir === 'close').map(e => e.at + ':' + e.by_id));
  return events.filter(e => !(e.ev === 'choose' && e.reason?.startsWith('直接結案時視為選了') && closes.has(e.at + ':' + e.by_id)));
}

// 真的退回幾次與「再給一次」幾次：從換版之後算。超過上限升級找人那次沒有退；再給一次會退一次、上限加 1（PLAT-571）。condId 給 null＝整步共用
export function backCounts(events, stepId, condId = null) {
  const mine = events.filter(e => (e.step_id === stepId && (!condId || e.condition_id === condId)));
  const from = Math.max(0, ...events.filter(e => e.ev === 'version' && (e.step_id === stepId || (parse(e.value).range || []).includes(stepId))).map(e => e.seq));
  const n = ev => mine.filter(e => e.ev === ev && e.seq > from && !parse(e.value).why).length;
  const retries = n('retry');
  return { rounds: Math.max(0, n('reject') - n('escalate') + retries), retries };
}
export const backRounds = (events, stepId, condId = null) => backCounts(events, stepId, condId).rounds;

// steps：cardWorkflow 的 steps；events：card_step_events；started：有人接單或有動作；
// doers(step) → { ids, role }：這一步誰做；escalators(back) → ids；review：reviewOf 的結果；leads：專案負責人
export function flowStatus({ steps, events = [], started = false, ownerId = null, doers, escalators, review = null, leads = [], isHuman = () => true }) {
  const lastPause = events.filter(e => e.ev === 'pause' || e.ev === 'resume').at(-1);
  const isPaused = lastPause?.ev === 'pause';
  const live = steps.filter(s => ['ready', 'review', 'stuck'].includes(s.status) && !s.removed);
  const all = live.map(s => ({ ...one(s), stepId: s.stepId, stepName: s.name }));
  if (isPaused) {
    const top = all.length ? all.reduce((a, b) => (RANK[b.kind] < RANK[a.kind] ? b : a)) : null;
    return { column: top ? COLUMN[top.kind] : '進行中', kind: 'paused', paused: true, ...(top ? { stepId: top.stepId, stepName: top.stepName } : {}) };
  }
  if (!all.length) {
    if (!steps.length || steps.some(s => s.status === 'pending')) return null;
    const ends = steps.filter(s => !s.removed).flatMap(s => [...(s.conditions || []).filter(x => x.type === 'approve').flatMap(x => (x.by || []).map(b => ({ id: b.participantId, at: b.at, act: 'agree' }))),
      ...(s.at && s.by ? [{ id: s.by.participantId, at: s.at, act: 'done' }] : [])]).filter(x => x.id && x.at).sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const end = ends.at(-1);
    return pack({ kind: 'done', ...(end ? { doneBy: end.id, doneAt: end.at, act: end.act } : {}) }, 0);
  }
  const top = all.reduce((a, b) => (RANK[b.kind] < RANK[a.kind] ? b : a));
  return pack(top, all.length - 1);

  function pack(x, more) {
    const { waits, ...rest } = x;
    return { column: COLUMN[x.kind], ...rest, ...(waits?.length ? { waits: waits.slice(0, MAX_WAITS) } : {}), ...(more ? { more } : {}) };
  }
  function doing(s, act = null) {
    const d = doers(s);
    const who = { waits: ids(d.ids), ...(!d.ids.length && d.role ? { role: d.role } : {}) };
    if (act) return { kind: 'doing', act, ...who };
    // 最後一次把這一步作廢的退回／換版；好幾步同時走時各認各的
    const lastBack = events.filter(e => ['back', 'version'].includes(e.ev) && (parse(e.value).range || []).includes(s.stepId)).at(-1), b = lastBack && parse(lastBack.value);
    // 退回重做：最後一次退回退到這一步、之後還沒標完成（標完成會離開 doing）
    if (lastBack?.ev === 'back' && (b.tos || [b.to]).includes(s.stepId) && lastBack.round) {
      const from = steps.find(x => x.stepId === b.from), max = from?.back ? from.back.max : (from?.conditions || []).find(x => x.back)?.back.max;
      return { kind: 'redo', ...who, round: lastBack.round, max: max ?? null, reason: cut(lastBack.reason) };
    }
    return { kind: started ? 'doing' : 'notStarted', ...who };
  }
  function one(s) {
    if (s.kind === 'decision' && !s.stopped) { // PLAT-573 等人選：能選的人不在就找專案負責人
      const who = ids(s.decision.who), b = events.filter(e => e.ev === 'back' && (parse(e.value).range || []).includes(s.stepId)).at(-1);
      if (s.decision.ai?.turn && s.decision.ai.who) return { kind: 'choose', waits: [s.decision.ai.who.participantId], item: cut(s.name) }; // PLAT-596 等 AI 直接選：不進人的「要你處理」
      return { kind: 'choose', waits: who.length ? who : ids(leads), item: cut(s.name), ...(s.decision.suggestion ? { ai: { result: cut(s.decision.suggestion.label), by: s.decision.suggestion.by?.participantId || null } } : {}), ...(b?.reason ? { reason: cut(b.reason) } : {}) };
    }
    if (s.version !== 2) return s.status === 'review' ? reviewing(s) : doing(s);
    if (s.stopped) return { kind: 'stopped', reason: cut(s.stopped.reason), stoppedBy: s.stopped.by?.participantId || null };
    const conds = s.conditions || [], acts = s.actions || [];
    const over = conds.find(x => x.state === 'escalated');
    if (over) return { kind: 'overLimit', waits: ids([...escalators(over.back || s.back), ...leads]), round: over.back?.max ?? s.back?.max ?? null, max: over.back?.max ?? s.back?.max ?? null, reason: cut((over.rejects || []).at(-1)?.reason) };
    const overAct = acts.find(x => x.state === 'escalated');
    if (overAct) return { kind: 'overLimit', act: 'ask', waits: ids(leads), ...(overAct.maxRounds ? { round: overAct.roundsUsed, max: overAct.maxRounds } : {}) };
    const lack = conds.filter(x => x.type === 'require' && x.state === 'missing');
    if (s.phase === 'before' && lack.length) return { kind: 'missing', items: lack.flatMap(x => x.items.filter(i => x.missing.includes(i.ref)).map(i => ({ key: i.key, ...(i.label ? { label: i.label } : {}) }))) };
    const sys = conds.find(x => x.type === 'protect' && x.state === 'waiting');
    if (sys?.held) return { kind: 'held', reason: cut(sys.held.reason), stoppedBy: sys.held.by?.participantId || null, waits: ids(sys.eligible) };
    if (s.auto) { // PLAT-573 自動步驟
      if (s.auto.state === 'failed') return { kind: 'autoFailed', act: s.auto.type, waits: ids(s.auto.deciders?.length ? s.auto.deciders : leads), reason: cut(s.auto.result) };
      if (s.auto.launcher && !s.auto.launcher.online) return { kind: 'autoOffline', act: 'script', launcher: cut(s.auto.launcher.name) };
      return { kind: 'autoRunning', act: s.auto.type };
    }
    const act = acts.find(x => x.state !== 'done');
    if (act?.openId) {
      const cur = act.rounds.at(-1), did = new Set(ids([...(cur?.answers || []), ...(cur?.confirms || [])].map(x => x.by)));
      return { kind: 'approve', act: act.state === 'waiting' ? 'answer' : 'confirm', waits: ids(act.state === 'waiting' ? act.who : act.confirmers.length ? act.confirmers : act.who).filter(id => !did.has(id)) };
    }
    // 平台保護：先同意才動手（PLAT-571／PLAT-674），已有 SHA 或已發請示就是等人核准，並同時保留做的人
    if (!act && sys && s.phase === 'doing') {
      if (sys.approval?.asked === false && !sys.sha) return doing(s, 'askApproval');
      const d = doers?.(s) || { ids: [], role: null };
      const doerList = d.ids.length ? d.ids : ownerId ? [ownerId] : [];
      return { kind: 'approve', act: 'protect', waits: ids(sys.approval?.missing), ...(doerList.length ? { doers: doerList } : {}) };
    }
    if (act || s.phase !== 'pass') return doing(s);
    // 做完要過：照順序第一個沒過的；檢查項目是一起開的，有輪到人的先說
    const first = conds.find(x => x.type !== 'require' && x.type !== 'check' && !passed(x));
    if (!first || first.type === 'gate') return doing(s); // PLAT-584 要先符合：平台查，不是等人
    if (first.type === 'judge') {
      const open = conds.filter(x => x.type === 'judge' && !passed(x));
      const human = open.find(x => x.turn === 'human' || x.turn === 'lead');
      if (human) return { kind: 'tick', waits: human.turn === 'lead' ? ids(leads) : ids(human.judges.human), item: cut(human.text), ...(human.turn === 'lead' ? { act: 'noJudge' } : {}), ...(human.ai ? { ai: { result: human.ai.result, by: human.ai.by?.participantId || null } } : {}) };
      const ai = open.find(x => x.turn === 'ai');
      if (ai) return { kind: 'aiJudging', waits: ids(ai.judges.ai).slice(0, 1), item: cut(ai.text) };
      return { ...doing(s, 'selfCheck'), item: cut(first.text) };
    }
    if (first.type === 'review') return reviewing(s);
    if (first.type === 'protect') {
      if ((!first.approval || first.approval.asked === false) && !first.sha) return doing(s, 'askApproval');
      const d = doers?.(s) || { ids: [], role: null };
      const doerList = d.ids.length ? d.ids : ownerId ? [ownerId] : [];
      return { kind: 'approve', act: 'agree', waits: ids(first.approval?.missing), ...(doerList.length ? { doers: doerList } : {}) };
    }
    const did = new Set(ids(first.by));
    return { kind: 'approve', act: 'agree', waits: first.pending ? ids(first.pending) : ids(first.eligible).filter(id => !did.has(id)) };
  }
  function reviewing(s) {
    const left = review?.state === 'changes' ? [] : (review?.reviewers || []).filter(x => !x.result);
    if (!left.length) return doing(s, 'sendReview');
    const people = left.filter(x => isHuman(x.participantId));
    return people.length ? { kind: 'approve', act: 'review', waits: ids(people) } : { kind: 'aiJudging', act: 'review', waits: ids(left) };
  }
}
