// 流程設定新版（version 2，試做分支，整套退得掉）
// 步驟多 when（什麼卡要走）、conditions（開始前要有、做完要過、出狀況時）；卡片鎖流程版本；條件回報、點頭、退回計次、作廢重簽、升級；流程體檢。
// 專案開關 flowV2:<專案>（預設關）：關著時伺服器完全不讀新欄位，流程、卡片、請同意都跟現在一樣。
// 人寫的字（名稱、說明、自己寫的條件、退回原因、回報內容）只當資料存與顯示，不放進給 AI 的指令句。
import { validateActions, computeActions, lockedVersions } from './flow-qa.js';
import { computeJudge, readLines, validateJudge } from './flow-judge.js';
import { backCounts } from './flow-status.js';
import { approvalActors, approvalEvent, approvalSeats } from './flow-delegation.js';
import '../public/flow-rules.js'; // 退回目標、退回上限、審核單、體檢，跟畫面同一份

const RULES = globalThis.AigileFlowRules;
export const { ancestors, descendants, backTarget, backOf, limitOf, sheetOf, isDecision, pathState, routeTo } = RULES;
export const runsFor = RULES.runs;

export const WHEN = ['always', 'major', 'minor', 'db'];
export const CHECK_KEYS = ['sha', 'diff', 'tests', 'req', 'spec', 'link', 'written', 'image'];
export const MAX_REPORT_DOCS = 4;
export const isReportImage = doc => ['png', 'jpg', 'jpeg'].includes(doc?.ext);
export const countReportImages = docs => new Set((Array.isArray(docs) ? docs : []).filter(doc => doc?.docId && isReportImage(doc)).map(doc => doc.docId)).size;
const ON_MISSING = ['block', 'back', 'owner'];
const AFTER_MS = { '4h': 4 * 3600_000, '12h': 12 * 3600_000, '1d': 24 * 3600_000, '3d': 72 * 3600_000 };
const AFTER = Object.keys(AFTER_MS);
export const REMIND_MAX = 3; // 逾時最多提醒幾次，再沒動就標紅
const RANK = { gate: 0, check: 1, judge: 2, review: 3, approve: 4 };
export const GATE_FACTS = ['review', 'auto']; // 要先符合：那一步審查通過、那一步自動做完成功（外面觸發也是自動步驟）
const NOT_ACT = new Set(['ask', 'judgeDispatch', 'timeout', 'timeoutThen', 'qaRemind']); // 平台自動通知與派工不算人員動靜
// 要人同意、有平台保護的系統步驟（pass 最後固定一關 protect，內容是那一步現在的 approval）
export const PROTECT_ACTIONS = new Set(['commit', 'pushMain', 'migrate', 'deploy']);
const SHA40 = /^[0-9a-f]{40}$/;
const COND_ID = /^[A-Za-z0-9_-]{1,32}$/;
const STEP_ID = /^[A-Za-z0-9_-]{1,64}$/;
export const DEFAULT_BACK = { to: 'prev', max: 2 };
export const isV2 = step => step?.version === 2;
export const isAuto = step => isV2(step) && !!step.auto;
export const hasV2 = flow => !!flow?.steps?.some(isV2);
export const settingKey = project => 'flowV2:' + project;
const parse = v => { try { return JSON.parse(v); } catch { return {}; } };
// 條件裡每一條要交的東西的代號：written 依序 written:1、written:2…，其他就是 key
export const refsOf = items => { let n = 0; return items.map(x => ({ ...x, ref: x.key === 'written' ? 'written:' + (++n) : x.key })); };

// 驗證一個 version 2 步驟的新欄位。check(條件, 英文錯誤訊息)；回傳要存的欄位與 pass 裡的審查設定（交給審查驗證）
export function validateV2Step(step, { check, members, humans, roles, scope, ext = null }) {
  const obj = v => check(v && typeof v === 'object' && !Array.isArray(v), 'Expected a workflow object');
  const when = step.when ?? 'always';
  check(WHEN.includes(when), 'Unknown step "when" (always, major, minor, db)');
  const c = step.conditions ?? {};
  obj(c);
  const ids = new Set();
  const cid = v => {
    check(typeof v === 'string' && COND_ID.test(v) && !ids.has(v) && v !== 'sys', 'Condition id must be unique in the step (letters, digits, _ or -)');
    ids.add(v);
    return v;
  };
  const items = raw => {
    check(Array.isArray(raw) && raw.length >= 1 && raw.length <= 20, 'Condition items: 1 to 20');
    const out = raw.map(x => {
      obj(x);
      check(CHECK_KEYS.includes(x.key), 'Unknown item key (sha, diff, tests, req, spec, link, written, image)');
      const label = x.label === undefined || x.label === null || x.label === '' ? null : typeof x.label === 'string' ? x.label.trim() : '';
      check(label === null || (label.length >= 1 && label.length <= 100), 'Item label must be up to 100 characters');
      check(x.key !== 'written' || label, 'A written item needs a label');
      const minImages = x.minImages ?? 1;
      if (x.key === 'image') check(Number.isInteger(minImages) && minImages >= 1 && minImages <= MAX_REPORT_DOCS, 'Images required: 1 to 4');
      else check(x.minImages === undefined, 'minImages is only allowed for image items');
      return { key: x.key, ...(label ? { label } : {}), ...(x.key === 'image' ? { minImages } : {}) };
    });
    check(out.filter(x => x.key === 'written').length <= 10, 'Up to 10 written items');
    const keys = out.filter(x => x.key !== 'written').map(x => x.key);
    check(new Set(keys).size === keys.length, 'Duplicate item key');
    return out;
  };
  const who = o => {
    obj(o);
    if (o.kind === 'lead') return { kind: 'lead' }; // 專案負責人（算擔任的人類）
    if (o.kind === 'requester') return { kind: 'requester' }; // 提出的人
    check(['person', 'role'].includes(o.kind) && typeof o.id === 'string', 'Pick a person, a role or the project lead');
    check(o.kind === 'person' ? members.has(o.id) : roles.has(o.id), 'Unknown person or role');
    return { kind: o.kind, id: o.id };
  };
  const back = b => {
    if (b === undefined || b === null) return null;
    obj(b);
    const to = b.to ?? 'prev';
    check(typeof to === 'string' && STEP_ID.test(to), 'Back "to" must be prev or a step id');
    const max = b.max ?? 2;
    check(Number.isInteger(max) && max >= 1 && max <= 5, 'Back max must be 1 to 5');
    return { to, max, ...(b.escalate ? { escalate: who(b.escalate) } : {}) };
  };
  const onMissing = v => { const x = v ?? 'block'; check(ON_MISSING.includes(x), 'onMissing must be block, back or owner'); return x; };
  const beforeIn = c.before ?? [];
  check(Array.isArray(beforeIn) && beforeIn.length <= 10, 'Up to 10 conditions before start');
  const before = beforeIn.map(x => {
    obj(x);
    check(x.type === 'require', 'Conditions before start must be "require"');
    return { id: cid(x.id), type: 'require', items: items(x.items), onMissing: onMissing(x.onMissing) };
  });
  const passIn = (c.pass ?? []).filter(x => x?.type !== 'protect'); // 平台保護固定由伺服器加，送來的不存
  check(Array.isArray(passIn) && passIn.length <= 20, 'Up to 20 conditions after work');
  let reviewRaw = null;
  const pass = passIn.map(x => {
    obj(x);
    check(Object.hasOwn(RANK, x.type), 'Unknown condition type (gate, check, judge, review, approve)');
    const id = cid(x.id);
    if (x.type === 'gate') { // 要先符合（平台查事實，不交東西、不用人點頭）；指到的步驟存檔後再驗（validateV2Flow）
      check(GATE_FACTS.includes(x.fact), 'Gate fact must be review or auto');
      check(typeof x.step === 'string' && STEP_ID.test(x.step) && x.step !== step.id, 'Gate must point to another step');
      check((step.skipWhen ?? 'never') === 'never', 'A step with gates cannot be skipped');
      return { id, type: 'gate', fact: x.fact, step: x.step };
    }
    if (x.type === 'check') return { id, type: 'check', items: items(x.items), onMissing: onMissing(x.onMissing) };
    if (x.type === 'judge') return { id, type: 'judge', ...validateJudge(x, { check, members, humans, roles }) }; // 檢查項目
    const b = back(x.back);
    if (x.type === 'review') {
      check(scope === 'card', 'Only per-card steps can require review');
      check(!reviewRaw, 'Only one review condition per step');
      reviewRaw = x;
      return { id, type: 'review', ...(b ? { back: b } : {}) };
    }
    check(Array.isArray(x.who) && x.who.length >= 1 && x.who.length <= 20, 'Pick 1 to 20 approvers');
    const list = x.who.map(who);
    check(new Set(list.map(o => o.kind + '/' + (o.id || ''))).size === list.length, 'Duplicate approver');
    check(list.every(o => o.kind !== 'person' || humans.has(o.id)), 'Only people can approve (pick a person or a role)');
    const one = list.length === 1 && list[0].kind === 'person';
    const mode = one ? 'any' : x.mode ?? 'any';
    check(['all', 'any', 'count'].includes(mode), 'Approve mode must be all, any or count');
    const count = mode === 'count' ? x.count : null;
    check(mode !== 'count' || (Number.isInteger(count) && count >= 1 && count <= 20), 'Approve count must be 1 to 20');
    return { id, type: 'approve', who: list, mode, ...(mode === 'count' ? { count } : {}), ...(b ? { back: b } : {}) };
  }).map((x, i) => [x, i]).sort((a, b) => RANK[a[0].type] - RANK[b[0].type] || a[1] - b[1]).map(([x]) => x); // 順序固定 gate → check → judge → review → approve
  let trouble = null;
  if (c.trouble !== undefined && c.trouble !== null) {
    obj(c.trouble);
    if (c.trouble.timeout) {
      obj(c.trouble.timeout);
      const t = c.trouble.timeout, hours = h => Number.isInteger(h) && h >= 1 && h <= 720;
      check(t.hours !== undefined ? hours(t.hours) : AFTER.includes(t.after), 'Timeout must be 4h, 12h, 1d or 3d, or 1 to 720 hours');
      check(!t.then || (hours(t.then.hours) && t.then.who), 'The second reminder needs hours (1 to 720) and someone');
      trouble = { timeout: { ...(t.hours !== undefined ? { hours: t.hours } : { after: t.after }), ...(t.notify ? { notify: who(t.notify) } : {}), ...(t.then ? { then: { hours: t.then.hours, who: who(t.then.who) } } : {}) } };
    }
  }
  const actions = validateActions(step.actions, { check, humans, roles, scope, ids });
  // 打字版：整步共用一個退回（次數也共用）；max 是 null＝不設上限
  let stepBack = null;
  if (c.back !== undefined && c.back !== null) {
    obj(c.back);
    const { to = 'prev', max = null } = c.back;
    check(typeof to === 'string' && STEP_ID.test(to), 'Back "to" must be prev or a step id');
    check(max === null || (Number.isInteger(max) && max >= 1 && max <= 20), 'Back max must be 1 to 20, or empty for no limit');
    stepBack = { to, max, ...(c.back.escalate ? { escalate: who(c.back.escalate) } : {}) };
  }
  const text = step.text === undefined || step.text === null ? null : { v: 1, lines: readLines(step.text, check) };
  const more = validateExtra(step, { check, obj, who, members, humans, scope, when, before, pass, actions, reviewRaw, ext });
  return { when, conditions: { before, pass, ...(stepBack ? { back: stepBack } : {}), ...(trouble ? { trouble } : {}) }, actions, reviewRaw, text, more };
}

// 決策點、自動步驟、通知、線（via）。ext＝專案現在有的連線與腳本 id（null＝不查，讀舊資料用）
export const HOOK_EV = ['start', 'done', 'back', 'stuck'];
const OPT_ID = /^[A-Za-z0-9_-]{1,32}$/;
function validateExtra(step, { check, obj, who, members, humans, scope, when, before, pass, actions, reviewRaw, ext }) {
  const out = {};
  const decision = step.kind === 'decision';
  check(step.kind === undefined || step.kind === null || decision, 'Unknown step kind');
  check(!(decision && step.auto), 'A decision cannot be automatic');
  if (step.via !== undefined && step.via !== null) {
    obj(step.via);
    const via = {};
    for (const [from, list] of Object.entries(step.via)) {
      check(STEP_ID.test(from) && (step.dependsOn || []).includes(from), 'via must name a prerequisite of the step');
      check(Array.isArray(list) && list.length >= 1 && list.length <= 10 && list.every(x => typeof x === 'string' && OPT_ID.test(x)) && new Set(list).size === list.length, 'via needs 1 to 10 answer ids');
      via[from] = [...list];
    }
    if (Object.keys(via).length) out.via = via;
  }
  if (decision) {
    const d = step.decision;
    obj(d);
    check(step.action === 'custom' && scope === 'card', 'A decision must be a custom per-card step');
    check(when === 'always', 'A decision applies to every card');
    check(!before.length && !pass.length && !actions.length && !reviewRaw && !step.review, 'A decision has no other conditions');
    check(Array.isArray(d.who) && d.who.length >= 1 && d.who.length <= 20, 'Pick 1 to 20 people to decide');
    const list = d.who.map(who);
    check(new Set(list.map(o => o.kind + '/' + (o.id || ''))).size === list.length, 'Duplicate decider');
    let suggest = null;
    if (d.suggest !== undefined && d.suggest !== null) {
      suggest = who(d.suggest);
      check(['person', 'role'].includes(suggest.kind), 'Suggest must be one AI or a role');
    }
    // AI 直接選（某一隻 AI 或某個角色裡的 AI）；它沒辦法選時交給 who 裡的人；等 waitMin 分鐘
    let ai = null;
    if (d.ai !== undefined && d.ai !== null) {
      obj(d.ai);
      ai = { who: who(d.ai.who), waitMin: d.ai.waitMin === undefined || d.ai.waitMin === null ? 10 : d.ai.waitMin };
      check(['person', 'role'].includes(ai.who.kind), 'The choosing AI must be one AI or a role');
      check(ai.who.kind !== 'person' || !humans.has(ai.who.id), 'The choosing AI must be an AI, not a person');
      check(Number.isInteger(ai.waitMin) && ai.waitMin >= 1 && ai.waitMin <= 1440, 'waitMin must be 1 to 1440 minutes');
      check(!suggest, 'Pick either "AI suggests" or "AI chooses", not both');
    }
    // 平台照規則選（從上往下第一條符合的算；都不符合交給人或固定答案）
    let rules = null;
    if (d.rules !== undefined && d.rules !== null) {
      obj(d.rules);
      check(!suggest && !ai, 'Pick only one chooser mode');
      check(Array.isArray(d.rules.items) && d.rules.items.length >= 1 && d.rules.items.length <= 10, 'Add 1 to 10 rules');
      const items = d.rules.items.map(r => {
        obj(r);
        check(typeof r.id === 'string' && COND_ID.test(r.id), 'Rule id: letters, digits, _ or -');
        obj(r.when);
        const f = r.when.field;
        check(['cardType', 'ownerRole', 'attachments', 'stepHandin', 'prevDecision'].includes(f), 'Unknown rule field');
        const op = r.when.op || (f === 'attachments' || f === 'stepHandin' ? 'has' : 'is');
        check(['is', 'isNot', 'has', 'hasNone'].includes(op), 'Unknown rule operator');
        const when = { field: f, op };
        if (f === 'cardType' || f === 'ownerRole') {
          check(typeof r.when.value === 'string' && r.when.value.trim().length > 0 && r.when.value.length <= 40, 'Rule value required');
          when.value = r.when.value.trim();
        } else if (f === 'attachments') {
          const kind = r.when.kind || 'any';
          check(['any', 'image'].includes(kind), 'Attachment kind must be any or image');
          when.kind = kind;
        } else if (f === 'stepHandin') {
          check(typeof r.when.stepId === 'string' && r.when.stepId.trim(), 'Rule stepId required');
          check(typeof r.when.itemKey === 'string' && ['sha', 'diff', 'tests', 'req', 'spec', 'link', 'written'].includes(r.when.itemKey), 'Unknown hand-in item');
          when.stepId = r.when.stepId.trim();
          when.itemKey = r.when.itemKey;
        } else if (f === 'prevDecision') {
          check(typeof r.when.stepId === 'string' && r.when.stepId.trim(), 'Rule decision stepId required');
          check(typeof r.when.value === 'string' && OPT_ID.test(r.when.value), 'Rule decision answer required');
          when.stepId = r.when.stepId.trim();
          when.value = r.when.value;
        }
        check(typeof r.optionId === 'string' && OPT_ID.test(r.optionId), 'Rule answer required');
        return { id: r.id, when, optionId: r.optionId };
      });
      check(new Set(items.map(x => x.id)).size === items.length, 'Duplicate rule id');
      obj(d.rules.fallback);
      const fbKind = d.rules.fallback.kind;
      check(['human', 'option'].includes(fbKind), 'Fallback must be human or option');
      let fallback = { kind: fbKind };
      if (fbKind === 'option') {
        check(typeof d.rules.fallback.optionId === 'string' && OPT_ID.test(d.rules.fallback.optionId), 'Fallback answer required');
        fallback = { kind: 'option', optionId: d.rules.fallback.optionId };
      }
      rules = { items, fallback };
    }
    check(Array.isArray(d.options) && d.options.length >= 2 && d.options.length <= 10, 'A decision needs 2 to 10 answers');
    const options = d.options.map(o => {
      obj(o);
      check(typeof o.id === 'string' && OPT_ID.test(o.id), 'Answer id: letters, digits, _ or -');
      const label = typeof o.label === 'string' ? o.label.trim() : '';
      check(label.length >= 1 && label.length <= 30, 'Answer must be 1 to 30 characters');
      return { id: o.id, label, end: o.end === true };
    });
    check(new Set(options.map(o => o.id)).size === options.length && new Set(options.map(o => o.label)).size === options.length, 'Duplicate answer');
    if (rules) {
      const optIds = new Set(options.map(o => o.id));
      for (const r of rules.items) check(optIds.has(r.optionId), 'Rule names an unknown answer');
      if (rules.fallback.kind === 'option') check(optIds.has(rules.fallback.optionId), 'Fallback names an unknown answer');
    }
    out.kind = 'decision';
    out.decision = { who: list, ...(suggest ? { suggest } : {}), ...(ai ? { ai } : {}), ...(rules ? { rules } : {}), options };
  } else check(step.decision === undefined || step.decision === null, 'Only a decision has answers');
  if (step.auto !== undefined && step.auto !== null) {
    const a = step.auto;
    obj(a);
    check(['api', 'script', 'trigger'].includes(a.type), 'Automatic step must be api, script or trigger');
    check(step.action === 'custom' && scope === 'card', 'Commit, push, migration, deployment and other system steps cannot be automatic');
    check(pass.every(c => c.type === 'check' && c.items.every(i => ['written', 'link'].includes(i.key))) && !actions.length && !reviewRaw && !step.review && !step.approval?.required, 'An automatic step cannot have checks, approvals, reviews or questions');
    check([0, 1, 3].includes(a.retry ?? 0), 'Retry must be 0, 1 or 3');
    check(Number.isInteger(a.timeoutMin) && a.timeoutMin >= 1 && a.timeoutMin <= 1440, 'Timeout must be 1 to 1440 minutes');
    const fail = who(a.fail || { kind: 'lead' });
    check(fail.kind !== 'requester', 'Pick a person, a role or the project lead');
    if (a.type === 'api') {
      check(typeof a.conn === 'string' && (!ext || ext.conns.has(a.conn)), 'Unknown connection');
      check(['status', 'callback'].includes(a.reply ?? 'status'), 'reply must be status or callback');
      out.auto = { type: 'api', conn: a.conn, reply: a.reply ?? 'status', retry: a.retry ?? 0, timeoutMin: a.timeoutMin, fail };
    } else if (a.type === 'trigger') { // 等外面的系統打一次性網址；不重跑（要再等一次就人按「再跑一次」，給新網址）
      check((a.retry ?? 0) === 0, 'An outside trigger cannot retry');
      out.auto = { type: 'trigger', retry: 0, timeoutMin: a.timeoutMin, fail };
    } else {
      check(typeof a.script === 'string' && (!ext || ext.scripts.has(a.script)), 'Unknown script');
      out.auto = { type: 'script', script: a.script, retry: a.retry ?? 0, timeoutMin: a.timeoutMin, fail };
    }
  }
  if (step.hooks !== undefined && step.hooks !== null) {
    check(Array.isArray(step.hooks) && step.hooks.length <= 10, 'Up to 10 notifications per step');
    const hooks = step.hooks.map(h => {
      obj(h);
      obj(h.to);
      check(typeof h.id === 'string' && COND_ID.test(h.id), 'Notification id: letters, digits, _ or -');
      check(HOOK_EV.includes(h.ev), 'Notification event must be start, done, back or stuck');
      let to;
      if (h.to.kind === 'group') to = { kind: 'group' };
      else if (h.to.kind === 'conn') { check(typeof h.to.id === 'string' && (!ext || ext.conns.has(h.to.id) || ext.keptHookConns?.has(h.to.id)), 'Unknown connection'); to = { kind: 'conn', id: h.to.id }; }
      else { to = who(h.to); check(to.kind !== 'requester', 'Pick a person, a role, the project lead, the group or a connection'); }
      return { id: h.id, ev: h.ev, to };
    });
    check(new Set(hooks.map(h => h.id)).size === hooks.length, 'Duplicate notification id');
    if (hooks.length) out.hooks = hooks;
  }
  return out;
}
// 決策點出來的線一定要寫是哪個答案；答案要存在
function validateVia(steps, check) {
  const byId = new Map(steps.map(s => [s.id, s]));
  check(!steps.some(isDecision) || steps.every(isV2), 'A workflow with decisions needs every step in the new format');
  for (const s of steps) for (const d of s.dependsOn) {
    const from = byId.get(d), list = s.via?.[d];
    if (!isDecision(from)) { check(!list, 'via is only for prerequisites that are decisions'); continue; }
    check(isV2(s) && !!list, 'A step after a decision must say which answers lead to it (via)');
    check(list.every(x => from.decision.options.some(o => o.id === x)), 'via names an unknown answer');
  }
}

// 存檔後補驗：退回目標要是這條流程裡的步驟
export function validateV2Flow(steps, check) {
  validateVia(steps, check);
  const byId = new Map(steps.map(s => [s.id, s]));
  const ids = new Set(steps.map(s => s.id));
  for (const s of steps.filter(isV2)) {
    for (const c of s.conditions.pass) if (c.back && c.back.to !== 'prev') check(ids.has(c.back.to) && c.back.to !== s.id, 'Back target must be another step in this workflow');
    const b = s.conditions.back; // 打字版可以退回這一步重做
    if (b && b.to !== 'prev') check(ids.has(b.to), 'Back target must be a step in this workflow');
    if (isDecision(s) && s.decision.rules) {
      for (const r of s.decision.rules.items) {
        const w = r.when;
        if (w.field === 'stepHandin') {
          const target = byId.get(w.stepId);
          check(!!target && target.id !== s.id && !isDecision(target), 'Rule references a missing step');
        } else if (w.field === 'prevDecision') {
          const target = byId.get(w.stepId);
          check(!!target && target.id !== s.id && isDecision(target), 'Rule references a missing decision');
          check(target.decision.options.some(o => o.id === w.value), 'Rule references a deleted answer');
        }
      }
    }
    for (const g of s.conditions.pass.filter(c => c.type === 'gate')) { // 要先符合指到的步驟要在這條流程、真的會審查／是自動步驟
      const t = steps.find(x => x.id === g.step);
      check(!!t && t.id !== s.id, 'Gate must point to another step in this workflow');
      check(g.fact === 'review' ? !!t.review || (isV2(t) && t.conditions.pass.some(c => c.type === 'review')) : !!t.auto, g.fact === 'review' ? 'Gate "review passed" must point to a step that requires review' : 'Gate "succeeded" must point to an automatic step');
    }
  }
}

// 退回／換版作廢重來的時間點；升級處理（再給一次／放行／停掉）只看作廢之後的，停掉只有換版才清
export function resetsOf(events) {
  const seq = new Map(), at = new Map(), version = new Map();
  for (const e of events) if (e.ev === 'back' || e.ev === 'version' || e.ev === 'jump') for (const id of parse(e.value).range || []) { seq.set(id, e.seq); at.set(id, e.at); if (e.ev === 'version') version.set(id, e.seq); }
  return { seq, at, version };
}
export function lastEscalation(events, stepId, condId, resets = resetsOf(events)) {
  return events.filter(e => e.step_id === stepId && e.condition_id === condId && ['escalate', 'retry', 'release', 'stop'].includes(e.ev)
    && e.seq > ((e.ev === 'stop' ? resets.version : resets.seq).get(stepId) || 0)).at(-1) || null;
}

// 每個決策點現在選的答案（退回作廢的不算；改選以最後一次為準）
export function choicesOf(flow, events, resets = resetsOf(events)) {
  const out = new Map();
  for (const s of flow.steps.filter(isDecision)) {
    const e = events.filter(x => x.ev === 'choose' && x.step_id === s.id && x.seq > (resets.seq.get(s.id) || 0)).at(-1);
    const id = e && parse(e.value).optionId;
    if (s.decision.options.some(o => o.id === id)) out.set(s.id, { ...parse(e.value), by: e.by_id, at: e.at, reason: e.reason || null, seq: e.seq });
  }
  return out;
}
// 沒選到的步驟（只看選過的答案）
export function deadOf(flow, choices, size) {
  const m = pathState(flow, { choice: Object.fromEntries([...choices].map(([k, v]) => [k, v.optionId])), closed: () => true, size });
  return new Set([...m].filter(([, v]) => v === 'dead').map(([k]) => k));
}
// 自動步驟：從最後一次「再跑」或作廢之後算。state：idle（還沒送）、running、queued（失敗、等自動重跑）、failed、ok、released
export function autoState(step, events, resets = resetsOf(events)) {
  const mine = events.filter(e => e.step_id === step.id && e.ev.startsWith('auto') && e.seq > (resets.seq.get(step.id) || 0));
  const from = mine.findLastIndex(e => e.ev === 'autoRetry'), cur = mine.slice(from + 1), last = cur.at(-1), v = last ? parse(last.value) : {};
  const state = !last ? 'idle' : last.ev === 'autoRun' ? 'running' : last.ev === 'autoOk' ? 'ok' : last.ev === 'autoRelease' ? 'released' : v.final ? 'failed' : 'queued';
  return { state, tries: cur.filter(e => e.ev === 'autoRun').length, gen: mine[from]?.seq || resets.seq.get(step.id) || 0, result: v.note || null, failKind: last?.ev === 'autoFail' ? v.kind || 'retry' : null, link: v.link || null, reason: last?.reason || null, at: last?.at || null, byId: last?.by_id || null, run: cur.filter(e => e.ev === 'autoRun').map(e => parse(e.value).run).at(-1) || null };
}
// 逾時：從步驟開始或上一次有動靜起算（日曆時間）；到時提醒一次，之後每過同樣時間再一次，最多 REMIND_MAX 次，再沒動標紅
// activity：負責這一步的人最近的動靜（訊息、卡片紀錄）。「等外部」「規格暫停」的停錶等那兩個做法做了再接
export function stepTimeout({ flow, step, startAt, marks, events, activity, now }) {
  const t = step.conditions?.trouble?.timeout;
  if (!t) return null;
  const near = new Set([step.id, ...ancestors(flow, step.id)]);
  const ats = [startAt, activity, ...marks.filter(m => near.has(m.step_id)).map(m => m.at),
    ...events.filter(e => !NOT_ACT.has(e.ev) && (near.has(e.step_id) || (parse(e.value).range || []).includes(step.id))).map(e => e.at)].filter(Boolean).map(String);
  const since = ats.sort().at(-1);
  const sent = events.filter(e => e.ev === 'timeout' && e.step_id === step.id && String(e.at) > since);
  const ms = t.hours ? t.hours * 3600_000 : AFTER_MS[t.after];
  const dueAt = new Date(Date.parse(sent.at(-1)?.at || since) + ms).toISOString();
  const past = now >= Date.parse(dueAt);
  const thenNow = !!t.then && now >= Date.parse(since) + ms + t.then.hours * 3600_000 && !events.some(e => e.ev === 'timeoutThen' && e.step_id === step.id && String(e.at) > since);
  return { ...(t.hours ? { hours: t.hours } : { after: t.after }), ...(t.notify ? { notify: t.notify } : {}), ...(t.then ? { then: t.then } : {}), thenNow, since, dueAt, reminded: sent.length, overdue: sent.length > 0 || past, red: sent.length >= REMIND_MAX && past, remindNow: past && sent.length < REMIND_MAX };
}

// 卡片上每一步的新版狀態（純函式，伺服器與測試共用）
// in：flow（鎖的快照）、marks（card_steps）、events（card_step_events，照 seq）、size、review(step, mark)→passed|rejected|waiting、
//     diffDone(sha)、protect(step)→null|{done,...}、eligible(who)→人類 id、nameOf(id)、me、may: { report(step), escalate(cond) }
// 平台保護綁哪個版本。這一步交的優先；部署步驟沒有自己的「要交 版本」時看前面「推主分支」交的。退回作廢的不算
export const wantsSha = s => !!s?.conditions?.pass?.some(c => c.type === 'check' && (c.items || []).some(x => x.key === 'sha'));
export function protectSha(flow, step, events, resetSeq) {
  const of = id => events.filter(e => e.ev === 'report' && e.step_id === id && e.seq > (resetSeq.get(id) || 0))
    .map(e => { try { return JSON.parse(e.value); } catch { return {}; } }).filter(x => x.key === 'sha' && SHA40.test(x.value || '')).at(-1)?.value || null;
  const own = of(step.id);
  if (own || step.action !== 'deploy' || wantsSha(step)) return own;
  const up = ancestors(flow, step.id);
  return flow.steps.filter(s => s.action === 'pushMain' && up.has(s.id)).map(s => of(s.id)).find(Boolean) || null;
}

export function computeV2({ flow, marks, events, size, review, reviewOnly = null, diffDone, diffVersions = [], protect, protectionWaived = () => false, waiveExplicitApprove = () => false, eligible,
  aiEligible = () => [], aiDown = () => null, judgePresence, delegations = {}, isActiveHuman = () => true,
  now = Date.now(), ownerId = null, nameOf, me, may, oldClosed = () => false }) {
  const sz = { size: size?.size === 'minor' ? 'minor' : 'major', touchesDb: !!size?.touchesDb };
  const runs = runsFor(sz);
  const resets = resetsOf(events), resetSeq = resets.seq, resetAt = resets.at;
  const live = e => e.seq > (resetSeq.get(e.step_id) || 0);
  const markOf = id => {
    const m = marks.find(x => x.step_id === id);
    return m && !(resetAt.has(id) && String(m.at) <= String(resetAt.get(id))) ? m : null;
  };
  const who = id => nameOf(id);
  const msgOf = e => (e.value ? parse(e.value).messageId || null : null); // 從訊息上按的點頭，value 記那則回覆
  const reportsOf = (stepId, condId) => events.filter(e => e.ev === 'report' && e.step_id === stepId && (!condId || e.condition_id === condId) && live(e))
    .map(e => ({ ...parse(e.value), by: who(e.by_id), at: e.at }));
  const versions = lockedVersions(events, live, who);
  const out = new Map();
  const closed = new Set(), dead = new Set();
  const choices = choicesOf(flow, events, resets);
  // 照前置順序算：前置都過了（完成／跳過／不走）這一步的關卡才開；舊格式步驟由呼叫的人告訴我們過了沒（oldClosed）
  const byId = new Map(flow.steps.map(s => [s.id, s])), topo = [], seen = new Set();
  const visit = id => { if (seen.has(id) || !byId.has(id)) return; seen.add(id); for (const d of byId.get(id).dependsOn || []) visit(d); topo.push(byId.get(id)); };
  flow.steps.forEach(s => visit(s.id));
  for (const s of topo) {
    // 決策點沒選到的線算死路；前面全是死路，這一步就不走（不擋後面），有一條活著就照活著的等
    const edges = (s.dependsOn || []).map(d => dead.has(d) ? 'dead' : !closed.has(d) ? 'wait' : isDecision(byId.get(d)) && !(s.via?.[d] || []).includes(choices.get(d)?.optionId) ? 'dead' : 'live');
    if (edges.length && edges.every(e => e === 'dead')) {
      dead.add(s.id);
      const why = [...(s.dependsOn || [])].find(d => !dead.has(d) && choices.has(d)) || [...choices.keys()].filter(d => ancestors(flow, s.id).has(d) && !dead.has(d)).at(-1);
      out.set(s.id, { status: 'notRun', branch: true, phase: 'done', when: s.when, notRun: why ? `「${byId.get(why).name}」選了「${choices.get(why).label}」，不走這一步` : '沒選到這條，不走這一步', conditions: [], mark: false });
      continue;
    }
    const depsOk = !edges.includes('wait');
    if (!isV2(s)) { if (oldClosed?.(s.id)) closed.add(s.id); continue; }
    const condEvents = id => events.filter(e => e.step_id === s.id && e.condition_id === id);
    // 退回計次：整步共用或各條自己的；再給一次＝上限加 1、次數接著算
    const counts = id => backCounts(events, s.id, s.conditions.back ? null : id);
    const backSet = (id, cond) => { const b = backOf(s, cond), n = counts(id); return { back: { ...b, max: limitOf(b.max, n.retries), ...(n.retries ? { baseMax: b.max } : {}) }, backCount: n.rounds }; };
    const lastEsc = id => lastEscalation(events, s.id, id, resets);
    if (!runs(s)) { out.set(s.id, { status: 'notRun', phase: 'done', when: s.when, notRun: `這張卡${sz.size === 'minor' ? '是小改' : '是大改'}${sz.touchesDb ? '、有動資料庫' : '、沒動資料庫'}，「${s.when}」不走這一步`, conditions: [] }); if (depsOk) closed.add(s.id); continue; }
    if (isDecision(s)) {
      const stop0 = lastEsc('sys')?.ev === 'stop', cur = choices.get(s.id) || null, pool = eligible(s.decision.who), open = depsOk && !stop0;
      const sug = events.filter(e => e.ev === 'suggest' && e.step_id === s.id && live(e)).at(-1), sv = sug && parse(sug.value);
      const seats = approvalSeats(approvalActors(pool, [], cur ? {} : delegations), [], me, who);
      const isPerson = me?.kind === 'human', mine = isPerson && seats.choices.length > 0, proxy = isPerson && !mine && !!may.manage;
      const inPool = me?.kind === 'ai' && !!s.decision.suggest && aiEligible([s.decision.suggest]).includes(me.id);
      // AI 直接選：輪到時叫醒那隻（ask 事件的時間＝開始等），沒選、說不確定、Token 過期或沒有 AI 就改請人
      const aiCfg = s.decision.ai || null, aiId = aiCfg ? aiEligible([aiCfg.who])[0] || null : null;
      let aiInfo = null;
      if (aiCfg) {
        const asked = events.filter(e => e.ev === 'ask' && e.step_id === s.id && e.condition_id === 'aichoose' && live(e)).at(-1);
        const declined = events.filter(e => e.ev === 'decline' && e.step_id === s.id && live(e)).at(-1);
        const due = asked ? Date.parse(asked.at) + aiCfg.waitMin * 60000 : null, down = aiId ? aiDown(aiId) : null;
        const handoff = !open || cur ? null : !aiId ? { why: 'none' } : down ? { why: down } : declined ? { why: 'declined', reason: declined.reason || '', at: declined.at } : due !== null && now >= due ? { why: 'late', at: new Date(due).toISOString() } : null;
        aiInfo = { who: aiId ? who(aiId) : null, waitMin: aiCfg.waitMin, since: asked?.at || null, due: due === null ? null : new Date(due).toISOString(), turn: open && !cur && !!aiId && !handoff, handoff };
      }
      const aiMine = !!aiInfo?.turn && me?.kind === 'ai' && me.id === aiId;
      const rulesCfg = s.decision.rules || null;
      const rulesInfo = rulesCfg ? { fallback: rulesCfg.fallback, count: rulesCfg.items.length, unmatched: open && !cur && rulesCfg.fallback.kind === 'human' } : null;
      out.set(s.id, { status: cur && depsOk ? 'done' : stop0 ? 'stuck' : null, kind: 'decision', phase: cur && depsOk ? 'done' : 'choose', when: s.when, conditions: [], mark: false, history: undefined,
        decision: { options: s.decision.options, who: seats.eligible, choices: seats.choices, ...(seats.delegates ? { delegates: seats.delegates } : {}), chosen: cur ? { optionId: cur.optionId, label: cur.label, by: who(cur.by), at: cur.at, ...(cur.onBehalf ? { onBehalf: who(cur.onBehalf) } : {}), ...(cur.reason ? { reason: cur.reason } : {}), ...(cur.proxy ? { proxy: true } : {}), ...(cur.jump ? { jump: true } : {}), ...(cur.suggested ? { suggested: cur.suggested } : {}), ...(cur.ai ? { ai: true } : {}), ...(cur.aiWas ? { aiWas: { ...cur.aiWas, label: cur.was || '' } } : {}), ...(cur.rules ? { rules: true, ruleIndex: cur.ruleIndex, ruleReason: cur.ruleReason } : {}), ...(cur.rulesWas ? { rulesWas: { ...cur.rulesWas, label: cur.was || '' } } : {}) } : null,
          suggestion: sug ? { optionId: sv.optionId, label: sv.label, by: who(sug.by_id), reason: sug.reason || '', at: sug.at } : null, ...(s.decision.suggest ? { suggester: s.decision.suggest, suggesters: aiEligible([s.decision.suggest]).slice(0, 1) } : {}),
          open, canChoose: open && (mine || proxy || aiMine), proxy, needsReason: !!cur || proxy || aiMine, canSuggest: open && !cur && inPool, // 前一步是同一隻 AI 也能建議
          range: [...descendants(flow, s.id)], ...(aiInfo ? { ai: aiInfo } : {}), ...(rulesInfo ? { rules: rulesInfo } : {}) },
        ...(stop0 ? { stopped: { by: who(lastEsc('sys').by_id), at: lastEsc('sys').at, reason: lastEsc('sys').reason || '' } } : {}) });
      if (cur && depsOk) closed.add(s.id);
      continue;
    }
    const mark = markOf(s.id);
    const up = ancestors(flow, s.id);
    const ancReports = flow.steps.filter(x => up.has(x.id)).flatMap(x => reportsOf(x.id));
    // 前面步驟鎖過的需求＝交出「確認過的需求」
    ancReports.push(...versions.filter(v => !v.void && up.has(v.stepId)).map(v => ({ key: 'req', ref: 'req', value: '第 ' + v.version + ' 版', by: v.by[0], at: v.at })));
    const ancSha = [...ancReports.filter(r => r.key === 'sha' && SHA40.test(r.value || ''))].sort((a, b) => String(b.at).localeCompare(String(a.at)))[0]?.value
      || marks.filter(m => up.has(m.step_id) && m.sha && markOf(m.step_id)).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0]?.sha || null;
    const itemState = (items, have, sha, byLabel = false) => refsOf(items).map(item => {
      if (item.key === 'diff') return { ...item, ok: diffDone(sha) };
      const matches = report => byLabel && item.key === 'written' && report.label !== undefined
        ? report.key === 'written' && report.label === item.label : report.ref === item.ref;
      const ok = have.some(report => {
        if (!matches(report)) return false;
        if (item.key === 'sha') return SHA40.test(report.value || '');
        if (item.key === 'image') return countReportImages(report.docs) >= (item.minImages ?? 1);
        return Boolean(String(report.value || '').trim() || report.docs?.length);
      });
      return { ...item, ok };
    });
    const before = s.conditions.before.map(c => {
      const have = ancReports.map(r => ({ ...r, ref: r.ref || r.key }));
      const st = itemState(c.items, have, ancSha, true).map( // 自己寫的項目照名稱對前面交的
        x => x.key === 'sha' && !x.ok && ancSha ? { ...x, ok: true } : x);
      const missing = st.filter(x => !x.ok);
      return { id: c.id, type: 'require', items: st.map(({ ok, ...x }) => x), onMissing: c.onMissing, state: missing.length ? 'missing' : 'passed', missing: missing.map(x => x.ref) };
    });
    const beforeOk = before.every(c => c.state === 'passed');
    const auto = s.auto ? autoState(s, events, resets) : null;
    const markDone = auto ? ['ok', 'released'].includes(auto.state) : mark?.status === 'done';
    const stop = [...s.conditions.pass, ...(s.actions || []), { id: 'sys' }].map(c => lastEsc(c.id)).find(e => e?.ev === 'stop');
    const autoOpen = !!auto && depsOk && beforeOk && !stop;
    const laterTouched = [...descendants(flow, s.id)].some(id => markOf(id) || events.some(e => e.step_id === id && !['ask', 'assign'].includes(e.ev) && !NOT_ACT.has(e.ev) && live(e))); // 平台發的通知不算動過
    const actions = computeActions({ step: s, events, resets, live, eligible, who, me, may, open: depsOk && beforeOk && !mark && !stop, stopped: !!stop, laterTouched, delegations });
    const actionsOk = actions.every(a => a.state === 'done');
    const pass = [];
    let gateOpen = false;
    const hasCheck = s.conditions.pass.some(c => c.type === 'check');
    // 打字版：做的人就是同意的人（例：主管看）才不用先標完成；做的是別人就要他先標完成
    // 比的是人，不是寫法：「@小王 做」「@專案負責人 同意」是同一個人也算
    const owners = (s.assignees?.length ? s.assignees : [s.assignee]).filter(Boolean), approvers = new Set(s.conditions.pass.filter(c => c.type === 'approve').flatMap(c => eligible(c.who))), doerIds = eligible(owners);
    const own = doerIds.length > 0 && !aiEligible(owners).length && doerIds.every(id => approvers.has(id));
    // 平台保護（提交、推、部署、遷移）：提交還沒輪到時，先問的、先同意的都不算；專案設定不用問時，舊流程同一步上的人類同意條件一併視為不用問
    const waived = PROTECT_ACTIONS.has(s.action) && !!protectionWaived(s);
    const hasProtection = PROTECT_ACTIONS.has(s.action) && !waived;
    const rawP = hasProtection ? protect(s) : null, pv = rawP && s.action === 'commit' && !depsOk ? { ...rawP, have: 0, done: false, by: [], asked: false, messageId: null, missing: (rawP.eligible || []).slice(0, 10).map(who) } : rawP;
    const gateOnly = !hasCheck && (!s.text || own) && s.conditions.pass.some(c => c.type === 'approve') && !s.conditions.pass.some(c => c.type === 'review') && !rawP;
    for (const c of s.conditions.pass) {
      const prevOk = pass.every(p => p.state === 'passed' || p.state === 'released');
      if (c.type === 'gate') { // 要先符合，看那一步現在的狀態；沒過標完成會被擋，人類（專案負責人、卡片負責人）寫原因可以放行
        const t = byId.get(c.step), tOut = out.get(c.step), tMark = t ? markOf(t.id) : null;
        const notRun = !t || !!tOut?.notRun || dead.has(c.step);
        const ok = !notRun && (c.fact === 'review' ? !!reviewOnly?.(t, tMark, resetAt.get(t.id) || null) : !!t.auto && autoState(t, events, resets).state === 'ok');
        const esc = lastEsc(c.id), released = esc?.ev === 'release';
        // 卡片負責人：現在的，或流程轉手前最早的那位（負責人會跟著流程轉給 AI）
        const kind = c.fact === 'auto' && t?.auto?.type === 'trigger' ? 'trigger' : c.fact;
        pass.push({ id: c.id, type: 'gate', fact: c.fact, kind, step: c.step, stepName: t?.name || '（已刪掉的步驟）', state: ok ? 'passed' : released ? 'released' : 'missing',
          ...(released ? { released: { by: who(esc.by_id), at: esc.at, reason: esc.reason || '' } } : {}), ...(notRun && !ok ? { notRun: true } : {}),
          canRelease: !ok && !released && depsOk && !markDone && !stop && me?.kind === 'human' && (!!may.manage || (!!ownerId && me.id === ownerId) || me.id === events.find(e => e.ev === 'ask' && e.condition_id === 'owner')?.reason) });
        continue;
      }
      if (c.type === 'check') {
        const have = reportsOf(s.id, c.id);
        const mineSha = have.filter(r => r.ref === 'sha' && SHA40.test(r.value || '')).at(-1)?.value || null;
        const effSha = mineSha || ancSha;
        const st = itemState(c.items, have, effSha);
        const missing = st.filter(x => !x.ok);
        const uploaded = missing.some(x => x.key === 'diff') && effSha && diffVersions.length ? [...new Set(diffVersions.map(v => v[0]).filter(Boolean))] : [];
        pass.push({ id: c.id, type: 'check', items: st.map(({ ok, ...x }) => x), onMissing: c.onMissing, state: missing.length ? 'missing' : 'passed', missing: missing.map(x => x.ref),
          ...(uploaded.length ? { diffMismatch: { expected: effSha, uploaded } } : {}),
          reported: have.map(r => ({ ref: r.ref, key: r.key, value: r.value, ...(r.docs ? { docs: r.docs } : {}), by: r.by, at: r.at })), canReport: depsOk && !markDone && !auto && !!may.report(s) });
        continue;
      }
      gateOpen = depsOk && beforeOk && actionsOk && prevOk && (markDone || gateOnly);
      const { back, backCount } = backSet(c.id, c);
      const esc = lastEsc(c.id);
      const rejects = condEvents(c.id).filter(e => e.ev === 'reject').map(e => ({ by: who(e.by_id), at: e.at, reason: e.reason || '', round: e.round }));
      const base = { id: c.id, type: c.type, back, backCount, round: backCount, rejects, ...(esc?.ev === 'release' ? { released: { by: who(esc.by_id), at: esc.at, reason: esc.reason || '' } } : {}) };
      const escalated = esc?.ev === 'escalate';
      if (c.type === 'judge') { // 檢查項目：要交都過、標完成後一起開，不用一條一條等
        const open = depsOk && beforeOk && actionsOk && !stop && (markDone || gateOnly) && pass.every(p => p.type === 'judge' || p.state === 'passed' || p.state === 'released');
        const firstOwner = events.find(e => e.ev === 'ask' && e.condition_id === 'owner')?.reason || ownerId; // 負責人跟著流程轉了，寫程式的照舊算最早的負責人
        const doers = new Set([firstOwner, mark?.by_id, ...events.filter(e => e.step_id === s.id && e.ev === 'report' && live(e)).map(e => e.by_id)].filter(Boolean));
        const j = computeJudge({ step: s, cond: c, events, live, aiPool: aiEligible(c.judge.ai || null).filter(id => !doers.has(id)), humanPool: c.judge.human ? eligible(c.judge.human) : [], doers: new Set(me && may.own?.(s) ? [me.id] : []),
          open, selfOpen: depsOk && beforeOk && !stop, who, me, manager: !!may.manage, esc, presence: judgePresence, now });
        pass.push({ ...base, ...j, canEscalate: escalated && may.escalate(back), asOverride: j.turn === 'human' && !!j.ai, doers: [...doers] });
        continue;
      }
      if (c.type === 'review') {
        const r = review(s, mark, resetAt.get(s.id) || null);
        const state = esc?.ev === 'release' ? 'released' : escalated ? 'escalated' : !gateOpen && r !== 'passed' ? 'waiting' : r;
        pass.push({ ...base, state, note: '審查照舊送審（aigile_review_request），審查者回覆；AI 可以審查', canDecide: false, canEscalate: escalated && may.escalate(back) });
        continue;
      }
      if (waived && waiveExplicitApprove(s)) {
        pass.push({ ...base, state: 'passed', who: c.who, mode: c.mode, ...(c.count ? { count: c.count } : {}), need: 1, have: 0, by: [], eligible: [], choices: [], pending: [], open: false, canDecide: false, canEscalate: false, waived: true, note: '依專案設定不用先問' });
        continue;
      }
      const basePool = eligible(c.who);
      const transfers = condEvents(c.id).filter(e => e.ev === 'transfer' && live(e));
      const actors = approvalActors(basePool, transfers, delegations, { active: isActiveHuman });
      const votes = new Map();
      for (const event of condEvents(c.id)) {
        if (event.ev !== 'approve' || !live(event)) continue;
        const { onBehalf } = approvalEvent(event.value);
        const principal = onBehalf || event.by_id;
        if (basePool.includes(principal) && !votes.has(principal)) {
          votes.set(principal, { ...who(event.by_id), at: event.at, ...(onBehalf ? { onBehalf } : {}), ...(msgOf(event) ? { messageId: msgOf(event) } : {}) });
        }
      }
      for (const vote of pv?.done ? pv.by : []) {
        const principal = vote.onBehalf || vote.participantId;
        if (basePool.includes(principal) && !votes.has(principal)) votes.set(principal, { ...vote, via: 'protect' });
      }
      const by = [...votes.values()];
      const seats = approvalSeats(actors, by, me, who);
      const need = c.mode === 'all' ? Math.max(1, basePool.length) : c.mode === 'count' ? c.count : 1;
      const passed = by.length >= need;
      const state = esc?.ev === 'release' ? 'released' : escalated ? 'escalated' : passed ? 'passed' : 'waiting';
      pass.push({ ...base, state, who: c.who, mode: c.mode, ...(c.count ? { count: c.count } : {}), need, have: by.length, by, ...seats, open: state === 'waiting' && gateOpen,
        ...(basePool.length < need ? { warning: '能點頭的人不夠' } : {}),
        canDecide: state === 'waiting' && gateOpen && me?.kind === 'human' && seats.choices.length > 0,
        canEscalate: escalated && may.escalate(back) });
    }
    if (hasProtection) {
      const p = pv;
      // 平台保護先同意才動手；不同意有三個（退回前一步、先擋著、停掉），只認人。先擋著不作廢已過的東西，解除後回到等同意
      const open = !!p && !p.done && depsOk && beforeOk && actionsOk && !mark && !stop;
      const transfers = condEvents('sys').filter(e => e.ev === 'transfer' && live(e));
      const actors = approvalActors(p?.eligible || [], transfers, delegations, { protectedStep: true, active: isActiveHuman });
      const seats = approvalSeats(actors, p?.by || [], me, who);
      const lastHold = condEvents('sys').filter(e => ['hold', 'unhold'].includes(e.ev) && live(e)).at(-1), held = open && lastHold?.ev === 'hold' ? { by: who(lastHold.by_id), at: lastHold.at, reason: lastHold.reason || '' } : null;
      const can = open && me?.kind === 'human' && (seats.choices.length > 0 || !!may.manage), set = backSet('sys', null);
      const sha = protectSha(flow, s, events, resets.seq);
      pass.push({ id: 'sys', type: 'protect', locked: true, label: '平台保護', state: !p || p.done ? 'passed' : 'waiting', ...(sha ? { sha } : {}),
        // 沒有「要交 版本」、前面也沒交過：做的人直接交在平台保護上（conditionId=sys）
        ...(!!p && !p.done && depsOk && beforeOk && !markDone && !stop && !wantsSha(s) && may.report(s) ? { canReportSha: true } : {}), ...(p ? { approval: { ...p, missing: seats.pending }, ...seats, open, back: { ...set.back, to: 'prev' }, backCount: set.backCount,
        rejects: condEvents('sys').filter(e => e.ev === 'reject').map(e => ({ by: who(e.by_id), at: e.at, reason: e.reason || '', round: e.round })), held, canDecide: can && !held, canUnhold: can && !!held,
        // 提交的同意，做的人標完成前，按的人自己可以撤回
        ...(s.action === 'commit' && !mark && depsOk && !stop && me?.kind === 'human' && (p.by || []).some(b => b.participantId === me.id) ? { canWithdraw: true } : {}) } : { approval: null, note: '這個流程這一步不用人同意' }) });
    }
    const allPassed = pass.every(p => p.state === 'passed' || p.state === 'released' || (p.type === 'gate' && markDone)); // 要先符合在標完成時查過；標完成後那一步再變不回頭擋
    // 單純收件在需求鎖版後就完成。保留其他條件、舊式審查與平台保護的原有流程。
    const intakeOnly = s.action === 'custom' && s.scope === 'card' && s.completion === 'manual'
      && !s.review && !s.approval?.required && !s.notes
      && !before.length && !pass.length && actions.length === 1 && actions[0].type === 'intake';
    const done = auto ? depsOk && markDone : allPassed && beforeOk && actionsOk
      && (markDone || (depsOk && ((intakeOnly && !stop) || (gateOnly && pass.length > 0))));
    const phase = stop ? 'pass' : mark?.status === 'skipped' || done ? 'done' : !beforeOk ? 'before' : markDone || (gateOnly && depsOk && actionsOk) ? 'pass' : 'doing';
    const held = pass.find(p => p.held)?.held || null;
    const status = stop || held ? 'stuck' : mark?.status === 'skipped' ? 'skipped' : done ? 'done' : phase === 'pass' ? 'review' : null; // null＝照前置算 pending／ready
    const backCount = Object.fromEntries(pass.filter(p => p.backCount).map(p => [p.id, p.backCount]));
    const history = events.filter(e => e.step_id === s.id && ['report', 'judge', 'approve', 'reject'].includes(e.ev) && !live(e)).slice(-50)
      .map(e => ({ ev: e.ev, conditionId: e.condition_id, ...(e.ev === 'report' ? { item: parse(e.value) } : e.ev === 'judge' ? { judge: parse(e.value) } : {}), ...(e.reason ? { reason: e.reason } : {}), by: who(e.by_id), at: e.at, void: true }));
    out.set(s.id, { status, phase, when: s.when, conditions: [...before, ...pass], ...(actions.length ? { actions } : {}), backCount, ...(s.text ? { text: s.text } : {}), ...(s.conditions.back ? { back: { ...backSet(null, null).back, count: counts(null).rounds } } : {}), escalated: pass.find(p => p.state === 'escalated')?.id || null,
      ...(stop ? { stopped: { by: who(stop.by_id), at: stop.at, reason: stop.reason || '' } } : {}), ...(held ? { held } : {}), ...(history.length ? { history } : {}), mark: !!mark, ...(gateOnly ? { noDoer: true } : {}),
      ...(auto ? { auto: { type: s.auto.type, ref: s.auto.conn || s.auto.script, reply: s.auto.reply, state: auto.state, tries: auto.tries, maxTries: 1 + s.auto.retry, gen: auto.gen, run: auto.run, open: autoOpen, at: auto.at, ...(auto.result ? { result: auto.result } : {}), ...(auto.link ? { link: auto.link } : {}), ...(auto.failKind ? { failKind: auto.failKind } : {}), ...(auto.reason ? { reason: auto.reason } : {}),
        fail: s.auto.fail, deciders: eligible([s.auto.fail]), canDecide: auto.state === 'failed' && autoOpen && me?.kind === 'human' && (eligible([s.auto.fail]).includes(me.id) || !!may.manage) } } : {}) });
    if (status === 'done' || status === 'skipped') closed.add(s.id);
  }
  return { steps: out, size: sz, runs, versions, dead, choices };
}
// 決策點前面真正做事的步驟（決策點、沒走到的往前找）
function prevWork(flow, step, dead) {
  const byId = new Map(flow.steps.map(s => [s.id, s])), out = new Set(), seen = new Set();
  const walk = id => { for (const d of byId.get(id)?.dependsOn || []) { if (seen.has(d) || dead.has(d)) continue; seen.add(d); if (isDecision(byId.get(d))) walk(d); else out.add(d); } };
  walk(step.id);
  return [...out];
}

// 流程體檢（存檔時回 warnings，不擋存檔），白話
export function flowHealth(definition, { humansInRole = () => [], leads = [] } = {}) {
  const warnings = [];
  for (const flow of definition.flows || []) {
    if (!hasV2(flow)) continue;
    warnings.push(...RULES.health(flow).map(w => ({ ...w, flowId: flow.id }))); // 跟畫面同一支；下面是要看名單才知道的
    for (const s of flow.steps.filter(isV2)) {
      for (const a of s.actions || []) for (const list of [a.who, a.confirm]) {
        if (list && !list.some(o => o.kind === 'requester' || (o.kind === 'person' ? true : o.kind === 'lead' ? leads.length : humansInRole(o.id).length))) warnings.push({ code: 'actionNobody', flowId: flow.id, stepId: s.id, actionId: a.id, message: `「${s.name}」的「${a.type === 'ask' ? '先問問題' : '收件整理'}」現在沒有人能回答或確認（角色只算擔任的人類）` });
      }
      for (const c of s.conditions.pass) {
        if (c.type === 'approve') {
          const n = new Set(c.who.flatMap(o => o.kind === 'person' || o.kind === 'requester' ? [o.id || 'requester'] : o.kind === 'lead' ? leads : humansInRole(o.id))).size;
          const need = c.mode === 'count' ? c.count : 1;
          if (n < need) warnings.push({ code: 'backWithoutGate', flowId: flow.id, stepId: s.id, conditionId: c.id, message: `「${s.name}」要人點頭，但現在${n ? '只有 ' + n + ' 位' : '沒有'}人能按（角色只算擔任的人類）` });
        }
      }
    }
  }
  return warnings;
}

// 舊流程複製成新版草稿（不存）：規則照搬成條件，人看過再存
export function copyToV2(flow, takenIds = [], toText = null) {
  let id = (flow.id + '-v2').slice(0, 64), n = 2;
  while (takenIds.includes(id)) id = (flow.id.slice(0, 58) + '-v2-' + n++);
  const notes = [];
  const steps = flow.steps.map(s => {
    const pass = [], items = [];
    if (s.completion === 'shaReported') items.push({ key: 'sha', label: '版本（40 碼 SHA）' });
    if (s.completion === 'diffUploaded') items.push({ key: 'diff', label: '程式比較（腳本上傳）' });
    if (s.completion === 'testsPassed') items.push({ key: 'tests', label: '測試報告與受測版本' });
    if (s.completion === 'written' && s.completionText) items.push({ key: 'written', label: s.completionText });
    if (items.length) pass.push({ id: 'c1', type: 'check', items, onMissing: 'block' });
    if (s.review) pass.push({ id: 'r1', type: 'review' });
    if (s.skipWhen === 'noDbChanges') notes.push(`「${s.name}」原本「沒改資料庫就跳過」：新版可以改設「只有動資料庫才走」（when: db），舊的跳過寫原因照用`);
    if (s.completion === 'acceptancePassed') notes.push(`「${s.name}」原本由驗收結果完成：新版可以加「要人點頭」`);
    const step = { ...s, version: 2, when: 'always', conditions: { before: [], pass } };
    return toText ? { ...step, text: { v: 1, lines: toText({ ...step, conditions: { before: [], pass: pass.filter(p => p.type !== 'review') } }).lines } } : step; // 審查照舊留在 step.review
  });
  return { flow: { ...flow, id, name: (flow.name + '（新版）').slice(0, 100), isDefault: false, cardTypes: [], steps }, notes };
}

// 決策點「平台照規則選」純函式評估（從上往下第一條符合的算）
const ITEM_LABEL = { sha: '版本（SHA）', diff: '程式比較', tests: '測試報告', req: '確認過的需求', spec: '規格文件', link: '連結', written: '文字／文件', image: '圖片／截圖' };
export function evalDecisionRules({ flow, step, cardType = '', ownerRole = '', hasAttachments = false, hasImages = false, marks = [], events = [], versions = [] }) {
  const cfg = step?.decision?.rules;
  if (!cfg) return null;
  const byId = new Map((flow?.steps || []).map(s => [s.id, s]));
  const resets = resetsOf(events), resetSeq = resets.seq;
  const live = e => e.seq > (resetSeq.get(e.step_id) || 0);
  const choices = choicesOf(flow, events);
  const opts = new Map((step.decision.options || []).map(o => [o.id, o]));

  const hasHandin = (stepId, itemKey) => {
    const reports = events.filter(e => e.step_id === stepId && e.ev === 'report' && live(e)).map(e => parse(e.value)).filter(Boolean);
    if (reports.some(r => (r.key === itemKey || String(r.ref || '').split(':')[0] === itemKey) && String(r.value || '').trim())) return true;
    if (itemKey === 'sha' && marks.some(m => m.step_id === stepId && SHA40.test(m.sha || ''))) return true;
    if (itemKey === 'req' && versions.some(v => !v.void && v.stepId === stepId)) return true;
    return false;
  };

  for (let i = 0; i < cfg.items.length; i++) {
    const r = cfg.items[i], w = r.when || {};
    let hit = false, reason = '';
    if (w.field === 'cardType') {
      const eq = cardType === w.value;
      hit = w.op === 'isNot' ? !eq : eq;
      reason = `卡片類型${w.op === 'isNot' ? '不是' : '是'}「${w.value}」`;
    } else if (w.field === 'ownerRole') {
      const eq = ownerRole === w.value;
      hit = w.op === 'isNot' ? !eq : eq;
      reason = `負責人角色${w.op === 'isNot' ? '不是' : '是'}「${w.value}」`;
    } else if (w.field === 'attachments') {
      const has = w.kind === 'image' ? !!hasImages : !!hasAttachments;
      hit = w.op === 'hasNone' ? !has : has;
      reason = (w.op === 'hasNone' ? '沒有' : '有') + (w.kind === 'image' ? '附圖片' : '附件');
    } else if (w.field === 'stepHandin') {
      const has = hasHandin(w.stepId, w.itemKey);
      hit = w.op === 'hasNone' ? !has : has;
      const tName = byId.get(w.stepId)?.name || w.stepId;
      reason = `「${tName}」${w.op === 'hasNone' ? '沒交' : '有交'}${ITEM_LABEL[w.itemKey] || w.itemKey}`;
    } else if (w.field === 'prevDecision') {
      const c = choices.get(w.stepId);
      const eq = c?.optionId === w.value;
      hit = w.op === 'isNot' ? !eq : eq;
      const target = byId.get(w.stepId), oLabel = target?.decision?.options?.find(o => o.id === w.value)?.label || w.value;
      reason = `「${target?.name || w.stepId}」${w.op === 'isNot' ? '沒選' : '選了'}「${oLabel}」`;
    }
    if (hit) {
      const opt = opts.get(r.optionId);
      return { matched: true, index: i + 1, ruleId: r.id, reason, optionId: r.optionId, label: opt?.label || r.optionId };
    }
  }
  const fb = cfg.fallback;
  if (fb?.kind === 'option') {
    const opt = opts.get(fb.optionId);
    return { matched: false, fallback: fb, optionId: fb.optionId, label: opt?.label || fb.optionId, reason: '預設答案（規則都不符合）' };
  }
  return { matched: false, fallback: fb || { kind: 'human' } };
}
