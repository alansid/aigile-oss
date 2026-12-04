// 階段交接：流程走完開下一階段的卡（帶上一階段交的東西與來源卡），下一階段可以退回上一階段（寫原因、有次數上限，超過找專案負責人）
// 不動資料庫：設定在流程（flow.next），兩張卡各記一筆 card_step_events（step_id＝_stage），再加一條 card_links related。
// 多對一：next.join 時掛進那條流程還沒結案的卡（沒有才開）；那張記 stageJoin，結案、退回都通知掛進來的卡負責人。
// 上游改版：來源卡的人按「上游改版」（內容有改／只改文字），下一段做到一半的擋住，由人選繼續／重做／退回。
// 人寫的字（標題、交的東西、退回原因）只當資料：存表、記卡片紀錄、放進通知，不組成給 AI 照做的指令。
import { everClaimed } from './cards.js';
import { descendants, hasV2, isDecision } from './flow-v2.js';
import { SYSTEM_ACTIONS } from './workflow.js';
import { hasBatchStart } from './collection-start.js';
import { closedByHand } from './flow-status.js';

const STAGE = '_stage', MAX_BACK = 3;
const doable = s => !isDecision(s) && !s.auto && !SYSTEM_ACTIONS.has(s.action); // 退回的目的地：人做的步驟（決策點、自動、平台保護不行）
const parse = v => { try { return JSON.parse(v) || {}; } catch { return {}; } };
const text = (v, max) => (typeof v === 'string' ? v.trim() : '').slice(0, max);

export function registerFlowStage({ route, db, collection, approvals, workflowRead, createCardBy, cardSeqByKey, cardKey, projectsOf, isManager, assertWritable, roIn, peopleMap, createMessage, ApiError, invalid, readJson, nowIso }) {
  const ev = (seq, kind, value, by, at, reason = null) => db.run('INSERT INTO card_step_events (card_seq, step_id, condition_id, ev, round, value, reason, by_id, at) VALUES (?,?,?,?,?,?,?,?,?)', seq, STAGE, null, kind, null, JSON.stringify(value), reason, by, at);
  const log = (seq, by, at, line) => db.run('INSERT INTO card_log (card_seq, at, by_id, via, text) VALUES (?,?,?,?,?)', seq, at, by, '系統', line);
  // 一張卡可以同時是別人的下一階段（{from}）又開了自己的下一階段（{to}），兩種分開查
  const toEv = seq => db.get("SELECT seq, value FROM card_step_events WHERE card_seq = ? AND step_id = ? AND ev = 'stage' AND json_extract(value, '$.from') IS NULL ORDER BY seq LIMIT 1", seq, STAGE);
  const fromEv = seq => db.get("SELECT seq, value FROM card_step_events WHERE card_seq = ? AND step_id = ? AND ev = 'stage' AND json_extract(value, '$.from') IS NOT NULL ORDER BY seq LIMIT 1", seq, STAGE);
  const joinedOf = seq => db.all("SELECT value FROM card_step_events WHERE card_seq = ? AND step_id = ? AND ev = 'stageJoin' ORDER BY seq", seq, STAGE).then(rs => rs.map(r => parse(r.value)));
  const setTo = (seq, value) => ["UPDATE card_step_events SET value = ? WHERE seq = (SELECT seq FROM card_step_events WHERE card_seq = ? AND step_id = ? AND ev = 'stage' AND json_extract(value, '$.from') IS NULL ORDER BY seq LIMIT 1)", [JSON.stringify(value), seq, STAGE]];
  const EVENT = 'INSERT INTO card_step_events (card_seq, step_id, condition_id, ev, round, value, reason, by_id, at) VALUES (?,?,?,?,?,?,?,?,?)';
  const LOG = 'INSERT INTO card_log (card_seq, at, by_id, via, text) VALUES (?,?,?,?,?)';
  const LINK = 'INSERT INTO card_links (from_seq, to_seq, kind, created_by, created_at) VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING';
  const card = seq => db.get('SELECT * FROM cards WHERE seq = ?', seq);
  const flowOf = async seq => { const l = await db.get('SELECT snapshot FROM card_flows WHERE card_seq = ?', seq); return l ? parse(l.snapshot) : null; };
  const say = (ctx, me, c, ids, body, requestId, ask = true) => {
    const to = [...new Set(ids)].filter(id => id && id !== me.id);
    return to.length ? createMessage(ctx, me, { project: c.project, text: body, recipientIds: to, replyFrom: ask ? [to[0]] : [], requestId }).catch(() => null) : null;
  };
  const managers = async (ctx, project) => [...(await peopleMap(ctx)).values()].filter(p => p.kind === 'human' && p.status === 'active' && projectsOf(p).includes(project) && !roIn(p, project)).map(p => p);
  const leads = async (ctx, project) => { const out = []; for (const p of await managers(ctx, project)) if (await isManager(ctx, p, project)) out.push(p.id); return out; };

  // 上一階段交的東西：每一步每一項留最後一次
  function outputsOf(flow, events) {
    const last = new Map();
    for (const e of events) if (e.ev === 'report') { const r = parse(e.value); last.set(e.step_id + '\u0000' + r.ref, { step: flow.steps.find(s => s.id === e.step_id)?.name || e.step_id, label: r.label || r.key, value: r.value || '', ...(r.docs?.length ? { docs: r.docs } : {}) }); }
    return [...last.values()];
  }

  // 卡片流程走完：有設下一階段就開卡；開過的（退回後重做完）通知下一階段那張
  async function closed(ctx, me, c, was, to) {
    if (to !== '已完成') return;
    const flow = await flowOf(c.seq);
    await joinedDone(ctx, me, c, flow);
    // 人直接結案：不開下一階段、不掛進收集卡
    if (!closedByHand(await db.all('SELECT ev, value, reason, by_id, at FROM card_step_events WHERE card_seq = ? ORDER BY seq', c.seq))) await handOff(ctx, me, c);
  }
  const ended = d => ['已完成', '已封存'].includes(d.status);
  // 掛進去的卡流程走完先停在「等下一段」，那張結案才放行（放行記一筆，之後那張重開也不再拉回來）
  async function stageWait(ctx, me, c, flow, events) {
    if (!flow?.next?.join || closedByHand(events) || events.some(e => e.ev === 'joinReleased' && e.step_id === STAGE)) return null;
    await handOff(ctx, me, c);
    const to = parse((await toEv(c.seq))?.value).to, d = to ? await card(to) : null;
    if (!d) return null;
    if (!ended(d)) return { cardId: cardKey(d) };
    const included = await collection.scope(d, await flowOf(d.seq));
    if (included && !included.has(c.seq)) return { cardId: cardKey(d) };
    await ev(c.seq, 'joinReleased', { by: d.seq }, 'system', nowIso());
    return null;
  }
  async function handOff(ctx, me, c) {
    const flow = await flowOf(c.seq), nx = flow?.next;
    if (!nx?.flowId) return;
    const people = await peopleMap(ctx);
    const actor = me || people.get(c.owner_id) || people.get(c.created_by);
    if (!actor) return;
    const at = nowIso(), done = await toEv(c.seq);
    if (done) {
      if (parse(done.value).joined) return;
      const down = parse(done.value).to && await card(parse(done.value).to);
      if (down) {
        await log(down.seq, 'system', at, `上一階段 ${cardKey(c)} 又走完了（退回後改好）`);
        await say(ctx, actor, down, [down.owner_id], `[通知] ${cardKey(down)}「${down.title}」的上一階段 ${cardKey(c)} 退回後改好、又走完了，可以接著做。`, `stage_redo_${c.seq}_${Date.parse(at)}`, false);
      }
      return;
    }
    // 先佔位：同時算到走完兩次只開一張
    const g = await db.run(`INSERT INTO card_step_events (card_seq, step_id, condition_id, ev, round, value, reason, by_id, at) SELECT ?,?,?,?,?,?,?,?,?
      WHERE NOT EXISTS (SELECT 1 FROM card_step_events WHERE card_seq = ? AND step_id = ? AND ev = 'stage' AND json_extract(value, '$.from') IS NULL)`, c.seq, STAGE, null, 'stage', null, '{"to":null}', null, 'system', at, c.seq, STAGE);
    if (!g.changes) return;
    const definition = await workflowRead(c.project), target = definition.flows?.find(f => f.id === nx.flowId);
    if (!target) {
      await log(c.seq, 'system', at, '流程走完，但設定的下一階段流程已經不在，沒開卡');
      await say(ctx, actor, c, await leads(ctx, c.project), `[通知] ${cardKey(c)} 流程走完，設定的下一階段流程已經不在，沒開下一階段的卡；請到流程設定改掉。`, `stage_gone_${c.seq}`, false);
      return;
    }
    const events = await db.all('SELECT * FROM card_step_events WHERE card_seq = ? ORDER BY seq', c.seq);
    const outputs = outputsOf(flow, events);
    const commitStep = flow.steps.find(s => s.action === 'commit');
    const commitSha = commitStep ? await db.get("SELECT sha FROM card_steps WHERE card_seq = ? AND step_id = ? AND status = 'done'", c.seq, commitStep.id) : null;
    const joinValue = { from: c.seq, flow: flow.name, outputs, ...(commitSha?.sha ? { commitSha: commitSha.sha } : {}) };
    const excluded = target.collection ? "('已封存', '已取消')" : "('已完成', '已取消')";
    const open = nx.join ? await db.get(`SELECT c.* FROM cards c JOIN card_flows f ON f.card_seq = c.seq WHERE c.project = ? AND f.flow_id = ? AND c.status NOT IN ${excluded} AND c.seq != ? ORDER BY c.seq DESC LIMIT 1`, c.project, target.id, c.seq) : null;
    if (open) {
      await db.batch([
        setTo(c.seq, { to: open.seq, joined: true }),
        [EVENT, [open.seq, STAGE, null, 'stageJoin', null, JSON.stringify(joinValue), null, 'system', at]],
        [LINK, [c.seq, open.seq, 'related', actor.id, at]],
        [LOG, [c.seq, at, 'system', '系統', `流程走完，掛進 ${cardKey(open)}（流程「${target.name}」），等它結案`]],
        [LOG, [open.seq, at, 'system', '系統', `${cardKey(c)}（流程「${flow.name}」）掛進來`]],
      ]);
      await say(ctx, actor, open, [open.owner_id], `[通知] ${cardKey(c)}「${c.title}」走完，掛進 ${cardKey(open)}「${open.title}」。`, `stage_join_${c.seq}`, false);
      if (target.collection) await approvals.after(open, ctx, actor);
      return;
    }
    const active = id => { const p = people.get(id); return p?.status === 'active' && projectsOf(p).includes(c.project) && !roIn(p, c.project) ? id : null; };
    const ownerId = active(nx.ownerId) || active(c.created_by) || active(c.owner_id) || actor.id;
    const lines = outputs.map(o => `- 「${o.step}」${o.label}：${o.value}${o.docs ? `（附 ${o.docs.map(d => d.name || d.id).join('、')}）` : ''}`);
    const reason = `上一階段 ${cardKey(c)}「${c.title}」（流程「${flow.name}」）走完開的卡。\n${lines.length ? '上一階段交的東西：\n' + lines.join('\n') : '上一階段沒有交東西。'}`;
    const seedTitle = nx.title ? nx.title.split('{來源卡標題}').join(c.title) : c.title;
    const title = (nx.join && hasBatchStart(target.collection?.start)
      ? (seedTitle.includes('{版號}') ? seedTitle.replaceAll('{版號}', '1') : seedTitle + ' v1') : seedTitle).slice(0, 100);
    const n = await createCardBy(actor, { project: c.project, title, reason, criteria: c.criteria || '', ownerId, requestId: `stage_${c.seq}` });
    await db.batch([
      setTo(c.seq, nx.join ? { to: n.seq, joined: true } : { to: n.seq }),
      [EVENT, [n.seq, STAGE, null, nx.join ? 'stageJoin' : 'stage', null, JSON.stringify(joinValue), null, 'system', at]],
      ...(hasV2(target) ? [['INSERT INTO card_flows (card_seq, flow_id, revision, snapshot, from_step, set_by, at) VALUES (?,?,?,?,?,?,?) ON CONFLICT (card_seq) DO NOTHING', [n.seq, target.id, definition.revision, JSON.stringify(target), null, 'system', at]]] : []),
      [LINK, [c.seq, n.seq, 'related', actor.id, at]],
      [LOG, [c.seq, at, 'system', '系統', `流程走完，開下一階段的卡 ${cardKey(n)}（流程「${target.name}」），等 ${people.get(ownerId)?.name || '?'} 接單`]],
      [LOG, [n.seq, at, 'system', '系統', `上一階段 ${cardKey(c)}（流程「${flow.name}」）走完開的卡`]],
    ]);
    await say(ctx, actor, { ...n, project: c.project }, [ownerId], `[交接] ${cardKey(n)}「${n.title}」：上一階段 ${cardKey(c)} 走完，交給你（流程「${target.name}」），請接單。上一階段交的東西寫在卡片說明。`, `stage_open_${c.seq}`);
    await approvals.after(await card(n.seq), ctx, actor).catch(() => null);
  }

  // 掛進來的卡：這張結案時通知它們的負責人
  async function joinedDone(ctx, me, c, flow) {
    const joined = await joinedOf(c.seq);
    if (!joined.length) return;
    const scope = await collection.scope(c, flow);
    const actor = me || (await peopleMap(ctx)).get(c.owner_id), at = nowIso();
    for (const j of joined) {
      if (scope && !scope.has(j.from)) continue;
      const src = await card(j.from);
      if (!src || ['已取消', '已封存'].includes(src.status)) continue;
      await log(src.seq, 'system', at, `掛進的 ${cardKey(c)} 結案了`);
      await approvals.after(src, ctx, actor).catch(() => null); // 等下一段的卡跟著走完
      if (actor) await say(ctx, actor, src, [src.owner_id], `[通知] ${cardKey(src)}「${src.title}」掛進的 ${cardKey(c)}「${c.title}」結案了。`, `stage_done_${c.seq}_${src.seq}_${Date.parse(at)}`, false);
    }
  }

  // 這張有步驟被退回：掛進來的卡負責人收通知（同一筆退回只通知一次）
  async function joinBack(c, events, ctx, me, flow) {
    if (!events.some(e => e.ev === 'stageJoin' && e.step_id === STAGE)) return;
    const scope = await collection.scope(c, flow);
    const joined = events.filter(e => e.ev === 'stageJoin' && e.step_id === STAGE && (!scope || scope.has(parse(e.value).from)));
    const back = joined.length ? events.filter(e => e.ev === 'back' && parse(e.value).why !== 'rechoose' && e.seq > joined[0].seq).at(-1) : null;
    if (!back) return;
    const at = nowIso();
    const g = await db.run(`INSERT INTO card_step_events (card_seq, step_id, condition_id, ev, round, value, reason, by_id, at) SELECT ?,?,?,?,?,?,?,?,?
      WHERE NOT EXISTS (SELECT 1 FROM card_step_events WHERE card_seq = ? AND step_id = ? AND ev = 'joinBackTold' AND round = ?)`, c.seq, STAGE, null, 'joinBackTold', back.seq, '{}', null, 'system', at, c.seq, STAGE, back.seq);
    if (!g.changes) return;
    const actor = me || (await peopleMap(ctx)).get(back.by_id) || (await peopleMap(ctx)).get(c.owner_id);
    for (const e of joined) {
      const src = await card(parse(e.value).from);
      if (!src) continue;
      await log(src.seq, 'system', at, `掛進的 ${cardKey(c)} 有步驟被退回：${back.reason || '沒寫原因'}`);
      if (actor) await say(ctx, actor, src, [src.owner_id], `[通知] ${cardKey(src)}「${src.title}」掛進的 ${cardKey(c)} 有步驟被退回，原因：${back.reason || '沒寫'}`, `stage_joinback_${c.seq}_${back.seq}_${src.seq}`, false);
    }
  }

  // 卡片上的「上一階段／下一階段」：給畫面和 AI 的 flowText
  async function view(c, events, me = null, ctx = null) {
    const urgent = events.some(e => e.ev === 'collectionUrgent' && e.step_id === STAGE);
    const excluded = new Set(events.filter(e => e.ev === 'collectionUrgentOut' && e.step_id === STAGE).map(e => e.round));
    const stages = events.filter(e => e.ev === 'stage' && e.step_id === STAGE).map(e => parse(e.value)).filter(s => !urgent || s.from);
    const joins = events.filter(e => e.ev === 'stageJoin' && e.step_id === STAGE && !excluded.has(e.seq)).map(e => parse(e.value));
    if (!stages.length && !joins.length) return null;
    const v = { ...stages.find(x => x.from), ...stages.find(x => !x.from) }, out = {}, lines = [];
    if (v.from) {
      const src = await card(v.from), max = (await flowOf(v.from))?.next?.maxBack || MAX_BACK;
      const backs = events.filter(e => e.ev === 'stageBack').length;
      if (src) out.from = { cardId: cardKey(src), title: src.title, status: src.status, flowName: v.flow || '', ...(v.outputs?.length ? { outputs: v.outputs } : {}) };
      const sf = await flowOf(v.from);
      out.back = { used: backs, max, steps: (sf?.steps || []).filter(doable).map(x => ({ stepId: x.id, name: x.name })) }; // 退回時可以選的步驟
      if (me && (me.id === c.owner_id || (me.kind === 'human' && !roIn(me, c.project) && await isManager(ctx, me, c.project)))) out.back.canBack = backs < max; // 這張卡的負責人或專案負責人
      if (src) lines.push(`上一階段：${cardKey(src)}（流程「${v.flow || ''}」）走完交過來的；上一階段交的東西有問題要退回：請寫原因找專案負責人，由人按退回（已退 ${backs}／${max} 次）。`);
    }
    if (v.to) {
      const d = await card(v.to);
      if (d) out.to = { cardId: cardKey(d), title: d.title, status: d.status, claimed: await everClaimed(db, d.seq), ...(v.joined ? { joined: true, flowName: (await flowOf(d.seq))?.name || '' } : {}) };
      if (d && v.joined) lines.push(`已掛進 ${cardKey(d)}，等它結案（現在：${d.status}）。`);
    }
    if (joins.length) {
      const list = [];
      for (const j of joins) {
        const src = await card(j.from);
        if (src) list.push({ cardId: cardKey(src), title: src.title, status: src.status, flowName: j.flow || '', ...(j.outputs?.length ? { outputs: j.outputs } : {}) });
      }
      out.joined = list;
      lines.push(`掛進這張的卡（${list.length}）：${list.map(x => x.cardId).join('、')}。`);
    }
    const mine = revisionOf(await stageEvents(c.seq));
    if (mine) {
      const r = mine.pending || mine.last, src = await card(r.from);
      out.revision = { cardId: src ? cardKey(src) : '', n: r.n, kind: r.kind, note: r.note, at: r.at, by: (await peopleMap(ctx)).get(r.by)?.name || '', pending: !!mine.pending, ...(r.outputs?.length ? { outputs: r.outputs } : {}), ...(mine.pending && me && await canChoose(ctx, me, c) ? { canChoose: true } : {}) };
      if (out.from && r.outputs?.length) out.from.outputs = r.outputs;
      if (mine.pending) lines.push(`上游改版 v${r.n} → v${r.n + 1}：這張卡暫停，不要做。等人在卡片上選繼續／重做／退回；你不能代選，需要的話發 [需確認]。`);
    }
    if (out.to && me) {
      const d = await card(v.to), lead = await isLead(ctx, me, c.project), theirs = revisionOf(await stageEvents(d.seq))?.last;
      if (lead || me.id === c.owner_id) out.to.canRevise = true;
      if (theirs && theirs.from === c.seq) out.to.revision = { n: theirs.n, kind: theirs.kind, note: theirs.note, ...(lead ? { canRejudge: true } : {}) };
    }
    if (lines.length) out.text = lines.join('\n');
    return out.from || out.to || out.joined ? out : null;
  }

  // 退回上一階段：這張卡的負責人或專案負責人；寫原因；超過次數交給專案負責人
  async function sendBack(ctx, me, c, src, reason, stepId) {
    const flow = await flowOf(src.seq);
    if (!hasV2(flow)) throw new ApiError(409, 'NO_STAGE', '上一階段的卡沒有新版流程，不能退回');
    const max = flow.next?.maxBack || MAX_BACK, used = (await db.get("SELECT COUNT(*) AS n FROM card_step_events WHERE card_seq = ? AND step_id = ? AND ev = 'stageBack'", c.seq, STAGE)).n;
    const at = nowIso();
    if (used >= max) {
      await log(c.seq, me.id, at, `想退回上一階段 ${cardKey(src)}，但已經退 ${used} 次（上限 ${max}），交給專案負責人：${reason}`);
      await say(ctx, me, c, await leads(ctx, c.project), `[需確認] ${cardKey(c)} 想退回上一階段 ${cardKey(src)}，但已經退 ${used} 次（上限 ${max}）。理由：${reason}\n選項：\n- 照退：到上一階段的卡換流程版本或調高上限\n- 不退：照現在的內容做下去`, `stage_limit_${c.seq}_${used}`);
      throw new ApiError(409, 'BACK_LIMIT', `已經退回上一階段 ${used} 次（上限 ${max}），已通知專案負責人處理`);
    }
    // 退到哪一步：沒指定就退到上一階段最後一個人做的步驟（決策點、自動、平台保護不能當目的地）
    const step = stepId ? flow.steps.find(s => s.id === stepId) : [...flow.steps].reverse().find(doable);
    if (!step || !doable(step)) throw invalid('stepId 要是上一階段流程裡人做的步驟（不能是決策點、自動步驟、提交／推／遷移／部署）');
    const range = [step.id, ...descendants(flow, step.id)];
    await db.batch([
      ['INSERT INTO card_step_events (card_seq, step_id, condition_id, ev, round, value, reason, by_id, at) VALUES (?,?,?,?,?,?,?,?,?)', [src.seq, step.id, null, 'back', null, JSON.stringify({ to: step.id, tos: [step.id], range, from: step.id, why: 'stage', card: c.seq }), reason, me.id, at]],
      ['INSERT INTO card_step_events (card_seq, step_id, condition_id, ev, round, value, reason, by_id, at) VALUES (?,?,?,?,?,?,?,?,?)', [c.seq, STAGE, null, 'stageBack', used + 1, JSON.stringify({ to: src.seq, step: step.id }), reason, me.id, at]],
      ['INSERT INTO card_log (card_seq, at, by_id, via, text) VALUES (?,?,?,?,?)', [src.seq, at, me.id, me.kind === 'human' ? '網頁' : 'API', `下一階段 ${cardKey(c)} 退回到「${step.name}」（第 ${used + 1} 次）：${reason}`]],
      ['INSERT INTO card_log (card_seq, at, by_id, via, text) VALUES (?,?,?,?,?)', [c.seq, at, me.id, me.kind === 'human' ? '網頁' : 'API', `退回上一階段 ${cardKey(src)} 的「${step.name}」（第 ${used + 1}／${max} 次）：${reason}`]],
    ]);
    await approvals.after(src, ctx, me).catch(() => null); // 重算欄位、負責人跟著流程轉、叫醒做那一步的人
    const now = await card(src.seq);
    await say(ctx, me, now, [now.owner_id], `[交接] ${cardKey(src)}「${src.title}」被下一階段 ${cardKey(c)} 退回到「${step.name}」（第 ${used + 1}／${max} 次），請改好再走完流程。原因：${reason}`, `stage_back_${c.seq}_${used + 1}`);
    return { cardId: cardKey(c), back: { to: cardKey(src), stepId: step.id, stepName: step.name, used: used + 1, max } };
  }
  async function cardFor(me, key) {
    const seq = await cardSeqByKey(key), c = seq ? await card(seq) : null;
    if (!c || !projectsOf(me).includes(c.project)) throw new ApiError(404, 'NOT_FOUND', '找不到這張卡');
    await assertWritable(me, c.project);
    return c;
  }
  const isLead = async (ctx, me, project) => me.kind === 'human' && !roIn(me, project) && await isManager(ctx, me, project);
  route('POST', '/api/cards/:id/stage-back', async ({ ctx, me, req, params }) => {
    const body = await readJson(req);
    const c = await cardFor(me, params.id);
    const from = parse((await fromEv(c.seq))?.value).from, src = from ? await card(from) : null;
    if (!src) throw new ApiError(409, 'NO_STAGE', '這張卡不是上一階段交過來的，沒有上一階段可以退');
    if (me.id !== c.owner_id && !await isLead(ctx, me, c.project)) throw new ApiError(403, 'FORBIDDEN', '只有這張卡的負責人或專案負責人能退回上一階段');
    const reason = text(body?.reason, 500);
    if (!reason) throw invalid('退回上一階段要寫原因（reason，500 字內）');
    return sendBack(ctx, me, c, src, reason, body?.stepId);
  });

  // ===== 上游改版 =====
  const KIND = { content: '內容有改', text: '只改文字' }, CHOICE = { continue: '繼續（照舊版）', redo: '重做（照新版）', back: '退回上一段' };
  const stageEvents = seq => db.all("SELECT seq, ev, value, reason, by_id, at FROM card_step_events WHERE card_seq = ? AND step_id = ? AND ev IN ('revise', 'reviseKind', 'reviseChoice') ORDER BY seq", seq, STAGE);
  // 最近一次改版；pending＝內容有改、下一段做到一半、還沒人選
  function revisionOf(events) {
    const list = events.filter(e => e.ev === 'revise');
    if (!list.length) return null;
    let open = null, last = null;
    for (const e of list) {
      const v = parse(e.value), judged = events.filter(x => x.ev === 'reviseKind' && parse(x.value).of === e.seq).at(-1);
      const r = { seq: e.seq, from: v.from, n: v.n, note: v.note, state: v.state, outputs: v.outputs, kind: judged ? parse(judged.value).kind : v.kind, by: e.by_id, at: e.at, ...(judged ? { judged: judged.reason } : {}) };
      const chosen = events.some(x => x.ev === 'reviseChoice' && parse(x.value).of >= e.seq);
      if (chosen) open = null; else if (r.kind === 'content' && r.state === 'doing') open = r;
      else if (r.kind === 'text' && open?.seq === r.seq) open = null;
      last = r;
    }
    return { last, pending: open };
  }
  const pendingOf = async seq => revisionOf(await stageEvents(seq))?.pending || null;
  // 擋住的時候：做事的入口（標步驟、交東西、點頭、選決策點）都回 409
  async function blocked(c) {
    const p = await pendingOf(c.seq);
    if (!p) return;
    const src = await card(p.from);
    throw new ApiError(409, 'UPSTREAM_CHANGED', `上游 ${src ? cardKey(src) : ''} 改版了（v${p.n} → v${p.n + 1}：${p.note}），這張卡暫停；要人在卡片上選「繼續／重做／退回」。AI 不能代選，請發 [需確認]。`);
  }
  // 下一段走到哪：closed＝結案不動、fresh＝還沒開工直接換新版、doing＝做到一半
  async function progressOf(d) {
    if (ended(d)) return 'closed';
    const st = (await db.get('SELECT state FROM card_flows WHERE card_seq = ?', d.seq))?.state;
    return (st ? st.includes('"kind":"notStarted"') : d.status === '待處理') ? 'fresh' : 'doing';
  }
  async function downOf(src) {
    const to = parse((await toEv(src.seq))?.value).to, d = to ? await card(to) : null;
    if (!d) throw new ApiError(409, 'NO_STAGE', '這張卡沒有下一階段的卡');
    return d;
  }
  async function tellRevision(ctx, me, src, d, r, state, at) {
    const head = `上游 ${cardKey(src)} 改版 v${r.n} → v${r.n + 1}（${KIND[r.kind]}）：${r.note}`;
    const what = state === 'closed' ? '這張卡已結案，只記一行' : r.kind === 'text' ? '只通知，照常做' : state === 'fresh' ? '還沒開工，已換新版' : '這張卡暫停，要人在卡上選繼續／重做／退回';
    await log(d.seq, me.id, at, `${head}；${what}`);
    if (state !== 'closed') await say(ctx, me, d, [d.owner_id], `[通知] ${cardKey(d)}「${d.title}」${head}。${what}。`, `stage_revise_${d.seq}_${r.n}_${r.kind}`, state === 'doing' && r.kind === 'content');
  }
  route('POST', '/api/cards/:id/revise', async ({ ctx, me, req, params }) => {
    const body = await readJson(req);
    const src = await cardFor(me, params.id);
    if (me.id !== src.owner_id && !await isLead(ctx, me, src.project)) throw new ApiError(403, 'FORBIDDEN', '只有這張卡的負責人或專案負責人能發改版');
    const kind = body?.kind ?? 'content', note = text(body?.note, 300);
    if (!KIND[kind]) throw invalid('kind 只能是 content（內容有改）或 text（只改文字）');
    if (!note) throw invalid('要寫一行改了什麼（note，300 字內）');
    const d = await downOf(src), at = nowIso();
    const state = await progressOf(d);
    const n = (await stageEvents(d.seq)).filter(e => e.ev === 'revise' && parse(e.value).from === src.seq).length + 1;
    const outputs = outputsOf(await flowOf(src.seq) || { steps: [] }, await db.all('SELECT * FROM card_step_events WHERE card_seq = ? ORDER BY seq', src.seq));
    await ev(d.seq, 'revise', { from: src.seq, n, kind, note, state, outputs }, me.id, at);
    await log(src.seq, me.id, at, `發上游改版 v${n} → v${n + 1}（${KIND[kind]}）給 ${cardKey(d)}：${note}`);
    await tellRevision(ctx, me, src, d, { n, kind, note }, state, at);
    await approvals.after(await card(d.seq), ctx, me).catch(() => null);
    return { cardId: cardKey(src), revision: { to: cardKey(d), n, kind, state } };
  });
  // 專案負責人在來源卡改判最近一次改版
  route('POST', '/api/cards/:id/revise-kind', async ({ ctx, me, req, params }) => {
    const body = await readJson(req);
    const src = await cardFor(me, params.id);
    if (!await isLead(ctx, me, src.project)) throw new ApiError(403, 'FORBIDDEN', '只有專案負責人能改判');
    const reason = text(body?.reason, 300);
    if (!KIND[body?.kind]) throw invalid('kind 只能是 content 或 text');
    if (!reason) throw invalid('改判要寫原因（reason）');
    const d = await downOf(src), r = revisionOf(await stageEvents(d.seq))?.last;
    if (!r || r.from !== src.seq) throw new ApiError(409, 'NO_REVISION', '還沒發過改版');
    if (r.kind === body.kind) throw new ApiError(409, 'SAME_KIND', `本來就是「${KIND[r.kind]}」`);
    const at = nowIso();
    await ev(d.seq, 'reviseKind', { of: r.seq, kind: body.kind }, me.id, at, reason);
    await log(src.seq, me.id, at, `改判上游改版 v${r.n + 1}：${KIND[r.kind]} → ${KIND[body.kind]}（${reason}）`);
    await tellRevision(ctx, me, src, d, { ...r, kind: body.kind }, r.state, at);
    await approvals.after(await card(d.seq), ctx, me).catch(() => null);
    return { cardId: cardKey(src), revision: { to: cardKey(d), n: r.n, kind: body.kind } };
  });
  // 那一棒選：繼續／重做／退回。只有人能選（卡片負責人是人就他，或專案負責人）
  const canChoose = async (ctx, me, d) => me.kind === 'human' && !roIn(me, d.project) && (me.id === d.owner_id || await isManager(ctx, me, d.project));
  route('POST', '/api/cards/:id/revise-choice', async ({ ctx, me, req, params }) => {
    const body = await readJson(req);
    const d = await cardFor(me, params.id);
    const p = await pendingOf(d.seq);
    if (!p) throw new ApiError(409, 'NO_REVISION', '這張卡沒有在等選的改版');
    if (!await canChoose(ctx, me, d)) throw new ApiError(403, 'FORBIDDEN', '只有這張卡的負責人（人類）或專案負責人能選；AI 不能代選');
    const choice = body?.choice, reason = text(body?.reason, 500);
    if (!CHOICE[choice]) throw invalid('choice 只能是 continue、redo 或 back');
    if (!reason) throw invalid('三種都要寫理由（reason）');
    const src = await card(p.from), at = nowIso();
    if (choice === 'back') await sendBack(ctx, me, d, src, reason);
    if (choice === 'redo') {
      const flow = await flowOf(d.seq), first = flow?.steps.find(doable);
      if (first) await db.run(EVENT, d.seq, first.id, null, 'back', null, JSON.stringify({ to: first.id, tos: [first.id], range: [first.id, ...descendants(flow, first.id)], from: first.id, why: 'upstream' }), reason, me.id, at);
    }
    await ev(d.seq, 'reviseChoice', { of: p.seq, choice }, me.id, at, reason);
    await log(d.seq, me.id, at, `上游改版 v${p.n + 1}：選「${CHOICE[choice]}」（${reason}）`);
    if (src) await log(src.seq, me.id, at, `下一階段 ${cardKey(d)} 對改版 v${p.n + 1} 選「${CHOICE[choice]}」（${reason}）`);
    await approvals.after(await card(d.seq), ctx, me).catch(() => null);
    return { cardId: cardKey(d), choice };
  });
  // 卡片那一句：暫停中等人選
  async function upstreamWait(c) {
    const p = await pendingOf(c.seq), src = p && await card(p.from);
    return p ? { card: src ? cardKey(src) : '', n: p.n } : null;
  }

  return { closed, view, joinBack, stageWait, blocked, upstreamWait };
}
