// 檢查項目條件（type: judge）與流程文字對照
// 純函式，不碰資料庫。判定記在 card_step_events（ev: judge），退回、換版的作廢沿用 resetsOf。
// 打的字、AI 的理由、人的原因只當資料。「人最後勾」「同意」只算人；做的 AI 不能判自己做的。
import '../public/flow-text.js';
export const JUDGE_MODES = ['human', 'ai', 'aiThenHuman', 'self'];
export const TEXT_MAX = { lines: 40, text: 200 };
export const JUDGE_ONLINE_MS = 10 * 60_000;
export const JUDGE_WAIT_MS = 30 * 60_000;
const LINE_ID = /^[A-Za-z0-9_-]{1,32}$/;
const parse = v => { try { return JSON.parse(v) || {}; } catch { return {}; } };

// 存檔收的原文：每行 { id, text, refs?, as?, judge? }；其他欄位不存
export function readLines(text, check) {
  check(text && typeof text === 'object' && Array.isArray(text.lines) && text.lines.length <= TEXT_MAX.lines, 'Step text: up to 40 lines');
  const ids = new Set();
  return text.lines.map(l => {
    check(l && typeof l === 'object' && typeof l.id === 'string' && LINE_ID.test(l.id) && l.id !== 'sys' && !ids.has(l.id), 'Line id must be unique in the step (letters, digits, _ or -)');
    ids.add(l.id);
    check(typeof l.text === 'string' && l.text.length <= TEXT_MAX.text && !/[\r\n]/.test(l.text), 'Each line is up to 200 characters, one line');
    check(l.as === undefined || l.as === null || l.as === 'check', 'Line "as" must be check');
    const who = list => {
      check(Array.isArray(list) && list.length <= 20 && list.every(w => w && typeof w === 'object' && ['person', 'role', 'lead', 'requester'].includes(w.kind)), 'Pick people, roles or the project lead');
      return list.map(w => ({ kind: w.kind, ...(['person', 'role'].includes(w.kind) ? { id: String(w.id ?? '').slice(0, 64) } : {}) }));
    };
    let judge = null;
    if (l.judge !== undefined && l.judge !== null) {
      check(typeof l.judge === 'object' && JUDGE_MODES.includes(l.judge.mode), 'Unknown judge mode (human, ai, aiThenHuman, self)');
      judge = { mode: l.judge.mode, ...(l.judge.ai?.length ? { ai: who(l.judge.ai) } : {}), ...(l.judge.human?.length ? { human: who(l.judge.human) } : {}) };
    }
    const refs = l.refs?.length ? (check(Array.isArray(l.refs) && l.refs.length <= 20, 'Up to 20 refs per line'), l.refs.map(r => {
      check(r && typeof r.label === 'string' && r.label.length <= 60, 'Ref needs a label');
      return { label: r.label, ...who([r])[0] };
    })) : null;
    return { id: l.id, text: l.text, ...(refs ? { refs } : {}), ...(l.as ? { as: l.as } : {}), ...(judge ? { judge } : {}) };
  });
}

// 解析結果 → 步驟欄位：跟畫面同一份（public/flow-text.js 的 compile）
export const compileText = globalThis.AigileFlowText.compile;

// 驗證一個 judge 條件：人最後勾只能選人（或有人的角色、專案負責人）；AI 判只能選 AI 或角色
export function validateJudge(x, { check, members, humans, roles }) {
  check(typeof x.text === 'string' && x.text.trim() && x.text.trim().length <= TEXT_MAX.text, 'Check item needs text (up to 200 characters)');
  const j = x.judge;
  check(j && typeof j === 'object' && JUDGE_MODES.includes(j.mode), 'Unknown judge mode (human, ai, aiThenHuman, self)');
  const list = (raw, onlyHuman) => {
    check(raw === undefined || (Array.isArray(raw) && raw.length <= 20), 'Up to 20 judges');
    return (raw || []).map(o => {
      if (o?.kind === 'lead' && onlyHuman) return { kind: 'lead' };
      check(o && ['person', 'role'].includes(o.kind) && (o.kind === 'person' ? members.has(o.id) : roles.has(o.id)), 'Pick a person or a role');
      check(o.kind !== 'person' || humans.has(o.id) === onlyHuman, onlyHuman ? 'Only people can tick last' : 'Pick an AI to judge');
      return { kind: o.kind, id: o.id };
    });
  };
  const ai = list(j.ai, false), human = list(j.human, true);
  check(!['human', 'aiThenHuman'].includes(j.mode) || human.length, 'Pick who ticks');
  return { text: x.text.trim(), judge: { mode: j.mode, ...(ai.length ? { ai } : {}), ...(human.length ? { human } : {}) } };
}

// 舊版的 ask 也算曾叫過；新版用獨立事件記目前判定人，退回與換版沿用 live。
function judgeSchedule({ step, cond, events, live, aiPool, presence, now, who }) {
  const calls = events.filter(e => e.step_id === step.id && e.condition_id === cond.id && live(e) &&
    (e.ev === 'judgeDispatch' || (e.ev === 'ask' && aiPool.includes(parse(e.value).to))))
    .map(e => ({ ...parse(e.value), seq: e.seq, at: e.at, legacy: e.ev === 'ask' }));
  const last = calls.at(-1);
  const called = [...new Set(calls.map(c => c.to).filter(Boolean))];
  const usable = aiPool.map(id => ({ id, ...presence(id) })).filter(p => p.usable);
  const open = usable.filter(p => !called.includes(p.id));
  const online = open.filter(p => p.online).sort((a, b) => b.seen - a.seen || a.calls - b.calls || a.lastCalled - b.lastCalled || a.id.localeCompare(b.id));
  const current = last?.to && usable.find(p => p.id === last.to);
  let next = null;
  if (!last || (last.to && (!current || now - Date.parse(last.at) >= JUDGE_WAIT_MS))) {
    const firstOffline = !last && cond.judge.ai?.length ? open[0] : null;
    const to = online[0]?.id || firstOffline?.id || null;
    const reason = last ? (current ? 'timeout' : 'unavailable') : to ? (online.length ? 'online' : 'specifiedOffline') : 'noOnline';
    next = { to, reason, after: last?.seq || 0 };
  }
  const active = next ? next.to : last?.to ?? null;
  const before = next ? last : calls.at(-2);
  const displayed = next || last;
  return {
    allowed: active ? [...new Set([...called, active])].filter(id => usable.some(p => p.id === id)) : [],
    active, ...(next ? { next } : {}),
    calls: calls.filter(c => c.to).map(c => ({ participantId: c.to, legacy: c.legacy, seq: c.seq, requestId: c.requestId })),
    detail: { ...(active ? { who: who(active) } : {}), ...(!next && last ? { at: last.at } : {}),
      reason: displayed?.reason || 'online', ...(before?.to ? { previous: { who: who(before.to), at: before.at } } : {}) },
  };
}

// 一個 judge 條件現在的狀態
// events：這張卡的事件（seq 順序）；live(e)：沒被作廢；aiPool／humanPool：能判的人（已扣掉做的 AI）；doers：做的人（self 用）
// open：輪到判（前置、要交都過、步驟標完成）；selfOpen：自己確認可以先勾；esc：升級處理；manager：我是不是專案負責人（人）
export function computeJudge({ step, cond, events, live, aiPool, humanPool, doers, open, selfOpen, who, me, manager, esc, presence, now }) {
  const mode = cond.judge.mode;
  const votes = events.filter(e => e.ev === 'judge' && e.step_id === step.id && e.condition_id === cond.id && live(e)).map(e => ({ ...parse(e.value), reason: e.reason || '', by_id: e.by_id, at: e.at, seq: e.seq }));
  const last = stage => votes.filter(v => v.stage === stage).at(-1) || null;
  const show = v => v && { result: v.result, reason: v.reason, by: who(v.by_id), at: v.at, ...(v.overrode ? { overrode: true } : {}) };
  const ai = last('ai'), human = last('human'), self = last('self');
  const needAi = mode === 'ai' || mode === 'aiThenHuman';
  const schedule = needAi && open && !ai && !human && !esc && presence
    ? judgeSchedule({ step, cond, events, live, aiPool, presence, now, who }) : null;
  const noJudge = needAi && !ai && !human && (schedule ? !schedule.active : !aiPool.length);
  const final = mode === 'ai' ? (human || ai) : mode === 'self' ? self : human; // mode ai 的 human：沒有 AI 可判時負責人代勾
  const state = esc?.ev === 'release' ? 'released' : esc?.ev === 'escalate' ? 'escalated'
    : final ? (final.result === 'pass' ? 'passed' : 'failed') : noJudge ? 'noJudge' : mode === 'aiThenHuman' && ai ? 'aiDone' : 'waiting';
  const mine = me && (
    mode === 'self' ? selfOpen && doers.has(me.id)
    : !open ? false
    : state === 'noJudge' ? manager
    : state === 'aiDone' || (mode === 'human' && state === 'waiting') ? me.kind === 'human' && humanPool.includes(me.id)
    : needAi && state === 'waiting' ? me.kind === 'ai' && (schedule?.allowed || aiPool).includes(me.id) : false);
  const turn = state === 'noJudge' ? 'lead' : state === 'aiDone' || (mode === 'human' && state === 'waiting') ? 'human' : needAi && state === 'waiting' ? 'ai' : mode === 'self' && state === 'waiting' ? 'self' : null;
  return { id: cond.id, type: 'judge', text: cond.text, mode, state, ...(ai ? { ai: show(ai) } : {}), ...(human ? { human: show(human) } : {}), ...(self ? { self: { by: who(self.by_id), at: self.at } } : {}),
    judges: { ai: needAi ? (schedule ? (schedule.active ? [who(schedule.active)] : []) : aiPool.map(who)) : [], human: mode === 'human' || mode === 'aiThenHuman' ? humanPool.map(who) : [] },
    ...(schedule ? { judgeAssignment: schedule.detail, judgeCalls: schedule.calls, ...(schedule.next ? { judgeNext: schedule.next } : {}) } : {}),
    open: open && ['waiting', 'aiDone', 'noJudge'].includes(state) && mode !== 'self', turn: open || mode === 'self' ? turn : null, canJudge: !!mine && ['waiting', 'aiDone', 'noJudge'].includes(state),
    canManagerJudge: !!(open && needAi && manager && me?.kind === 'human' && ['waiting', 'aiDone', 'noJudge'].includes(state)) };
}

// 這一票怎麼記：回 { error: [狀態碼, 代碼, 訊息] } 或 { stage, final, overrode }
export function judgeVote(cur, me, result, reason, doers, managerOverride = false) {
  const err = (status, code, message) => ({ error: [status, code, message] });
  if (!['pass', 'fail'].includes(result)) return err(400, 'INVALID_REQUEST', 'result 只能是 pass 或 fail');
  if (['passed', 'failed', 'released', 'escalated'].includes(cur.state)) return err(409, 'CONDITION_NOT_READY', cur.state === 'escalated' ? '退回超過上限，等升級處理' : '這一條已經判過了');
  if (!cur.turn) return err(409, 'CONDITION_NOT_READY', '還沒輪到判（前置、要交都要先過、這一步要先標完成）');
  if (managerOverride) {
    if (me.kind !== 'human' || !cur.canManagerJudge) return err(403, 'NOT_JUDGE', '只有專案負責人可以直接判這一條');
    if (!reason) return err(400, 'REASON_REQUIRED', '專案負責人放行或退回需要填理由');
    return { stage: 'human', final: result, overrode: !!cur.ai && cur.ai.result !== result, managerOverride: true };
  }
  if (cur.turn === 'ai' && me.kind === 'ai' && doers.has(me.id)) return err(403, 'JUDGE_IS_DOER', '做的 AI 不能判自己做的');
  if (!cur.canJudge) return err(403, 'NOT_JUDGE', cur.turn === 'ai' ? '這一條先由 AI 判' : cur.turn === 'lead' ? '沒有別的 AI 可判，要專案負責人勾' : '你不在能判這一條的人裡');
  if (cur.turn === 'self') return result === 'pass' ? { stage: 'self', final: 'pass' } : err(400, 'INVALID_REQUEST', '自己確認只能勾「符合」；不符合就先改好');
  if (cur.turn === 'ai') return reason ? { stage: 'ai', final: cur.mode === 'ai' ? result : null } : err(400, 'REASON_REQUIRED', 'AI 判定一定要寫理由（reason）');
  const overrode = cur.turn === 'human' && !!cur.ai && cur.ai.result !== result;
  if (!reason && (overrode || cur.turn === 'lead' || (result === 'fail' && !cur.ai))) return err(400, 'REASON_REQUIRED', overrode ? '跟 AI 判的不一樣，要寫原因（reason）' : cur.turn === 'lead' ? '沒有 AI 判、負責人代勾，要寫原因（reason）' : '不符合要寫原因（reason）');
  return { stage: 'human', final: result, ...(overrode ? { overrode: true } : {}) };
}
