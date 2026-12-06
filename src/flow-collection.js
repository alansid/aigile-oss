import { includesCommit } from './review-manifest.js';
import { protectSha, resetsOf } from './flow-v2.js';
import { batchTrigger, hasBatchStart, nextBatchSlot } from './collection-start.js';

const STAGE = '_stage';
const CUT = 'collectionCut';
const CHECK = 'collectionCheck';
const MOVE = 'collectionMove';
const KEEP = 'collectionKeep';
const JOIN = 'stageJoin';
const BATCH = 'collectionBatch';
const URGENT_OUT = 'collectionUrgentOut';
const SHA = /^[a-f0-9]{40}$/;
const VERSION = /\bv?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\b/;
const liveCard = "c.status NOT IN ('已完成','已封存','已取消')";
const parse = value => { try { return JSON.parse(value) || {}; } catch { return {}; } };
const eventsOf = (db, seq) => db.all("SELECT * FROM card_step_events WHERE card_seq = ? AND (step_id = ? OR ev IN ('back', 'version', 'jump')) ORDER BY seq", seq, STAGE);
const event = 'INSERT INTO card_step_events (card_seq, step_id, condition_id, ev, round, value, reason, by_id, at)';
const args = (seq, ev, round, value, by, at) => [seq, STAGE, null, ev, round, JSON.stringify(value), null, by, at];
const cutsOf = (rows, flowId) => rows.filter(e => e.ev === CUT && parse(e.value).flowId === flowId);
const movedByJoin = rows => new Map(rows.filter(e => e.ev === MOVE || e.ev === URGENT_OUT).map(e => [e.round, parse(e.value).to]));
const joinRows = rows => rows.filter(e => e.ev === JOIN);
const before = (join, cut) => join.seq < cut.seq && (join.at < cut.at || (join.at === cut.at && join.seq <= (parse(cut.value).lastJoin || cut.seq)));
const cutoffActive = (cut, flow, rows) => !!cut && (parse(cut.value).start || cut.seq > (resetsOf(rows).seq.get(flow.collection.stepId) || 0));
const batchVersionOf = rows => rows.find(e => e.ev === BATCH)?.round || 1;
function pendingJoins(rows) {
  const moved = movedByJoin(rows);
  return joinRows(rows).filter(e => !moved.has(e.seq));
}
const activeCutSql = `NOT EXISTS (
  SELECT 1 FROM card_step_events WHERE card_seq = ? AND seq > ? AND
  ((ev = 'collectionCut' AND json_extract(value, '$.flowId') = ?)
   OR (? AND ev IN ('back','version','jump') AND ? IN (SELECT value FROM json_each(card_step_events.value, '$.range'))))
)`;
const activeCutArgs = (card, cut, flow) => [card.seq, cut.seq, flow.id, parse(cut.value).start ? 0 : 1, flow.collection.stepId];

function deploymentOf(c, f, steps, approve, resets) {
  const status = s => steps.find(x => x.stepId === s.id)?.status;
  const deploys = f.flow.steps.filter(s => s.action === 'deploy');
  const deploy = deploys.find(s => status(s) === 'done') || deploys.find(s => !['skipped', 'notRun'].includes(status(s)))
    || (deploys.length && f.flow.steps.find(s => s.action === 'pushMain' && status(s) === 'done'));
  if (!deploy) return null;
  if (!deploy) return null;
  const approval = approve(deploy);
  const requested = approval?.batch?.valid === false || approval?.shaMismatch ? [] : approval?.items || (approval?.sha ? [approval] : []);
  const reported = protectSha(f.flow, deploy, f.v2.events, resets.seq);
  const done = steps.find(x => x.stepId === deploy.id);
  const sha = done?.sha || reported || requested[0]?.sha;
  if (!SHA.test(sha || '')) return null;
  const repoUrl = requested.find(x => x.sha === sha && x.repo)?.repo;
  const repo = repoUrl ? f.repos.find(r => r.url === repoUrl) : f.repos.find(r => r.primary) || (f.repos.length === 1 ? f.repos[0] : null);
  const ask = f.asks.find(m => m.id === approval?.messageId);
  const version = VERSION.exec(c.title)?.[0] || VERSION.exec(ask?.text || '')?.[0];
  return { sha, repo, done: done?.status === 'done', ...(version ? { version } : {}) };
}

export function registerFlowCollection({ route, db, cardSeqByKey, cardKey, projectsOf, roIn, assertWritable, isManager, peopleMap,
  createCardBy, readJson, ApiError, invalid, nowIso, repoKeyOf, gitFetch, v2On, after }) {
  const card = seq => db.get('SELECT * FROM cards WHERE seq = ?', seq);

  async function recordStart(c, flow, rows, trigger, by = { id: 'system', name: '' }) {
    if (!trigger || ['已完成', '已取消', '已封存'].includes(c.status)) return false;
    const version = batchVersionOf(rows), { stepId, verify } = flow.collection;
    const lastJoin = trigger.reason === 'count' ? pendingJoins(rows).sort((a, b) => a.at.localeCompare(b.at) || a.seq - b.seq)[flow.collection.start.count - 1]?.seq : null;
    const value = { flowId: flow.id, version, name: stepId, label: flow.steps.find(s => s.id === stepId)?.name || '',
      by: by.name || '', verify, start: trigger.reason, ...(lastJoin ? { lastJoin } : {}) };
    // Serialize competing starts on the flow row before checking for a cutoff.
    const [, changes] = await db.batch([
      ['UPDATE card_flows SET revision = revision WHERE card_seq = ?', [c.seq]],
      [event + ` SELECT ?,?,?,?,?,?,?,?,? WHERE
      NOT EXISTS (SELECT 1 FROM card_step_events WHERE card_seq = ? AND step_id = ? AND ev = ? AND json_extract(value, '$.flowId') = ?)
      AND EXISTS (SELECT 1 FROM card_step_events j WHERE j.card_seq = ? AND j.step_id = ? AND j.ev = ? AND j.at <= ?
        AND NOT EXISTS (SELECT 1 FROM card_step_events m WHERE m.card_seq = j.card_seq AND m.step_id = ? AND m.round = j.seq AND m.ev IN (?,?)))`,
        [...args(c.seq, CUT, version, value, by.id, trigger.at), c.seq, STAGE, CUT, flow.id, c.seq, STAGE, JOIN, trigger.at, STAGE, MOVE, URGENT_OUT]]
    ]);
    return !!changes;
  }

  async function mayStart(ctx, me, c, start) {
    if (!me || me.kind !== 'human' || !start?.manual || roIn(me, c.project)) return false;
    return start.manual === 'lead' ? await isManager(ctx, me, c.project) : start.manual === me.id;
  }

  // The cut event orders joins with the flow transition. Writing the same cut twice is harmless.
  async function recordCut(c, f, steps, approve, me, resets) {
    const { flow, v2, people } = f;
    const setup = flow.collection, definition = flow.steps.find(s => s.id === setup.stepId);
    const step = steps.find(s => s.stepId === setup.stepId);
    if (!step || step.branch || ['skipped', 'notRun', 'pending', 'stopped'].includes(step.status)) return;
    const reset = resets.seq.get(step.stepId) || 0;
    const approval = ['pushMain', 'deploy'].includes(step.action) ? approve(definition) : null;
    const ask = approval?.sha && !approval.shaMismatch && approval.batch?.valid !== false
      ? f.asks.find(m => m.id === approval.messageId && m.created_at > (resets.at.get(step.stepId) || '')) : null;
    if (!ask && step.status !== 'done') return;
    const prior = cutsOf(v2.events, flow.id).at(-1), old = parse(prior?.value);
    if (prior && old.name === step.stepId && old.reset === reset && (!ask || old.ask === ask.id)) return;
    const finished = prior && v2.events.some(e => e.ev === 'collectionClosed' && e.round === prior.seq);
    const version = prior ? old.version + Number(!!finished && old.reset !== reset) : batchVersionOf(v2.events);
    const terminal = v2.events.filter(e => e.step_id === step.stepId && e.seq > reset
      && ['approve', 'judge', 'choose', 'autoOk', 'autoRelease'].includes(e.ev)).at(-1);
    const mark = f.marks.find(m => m.step_id === step.stepId && m.status === 'done');
    const lastAction = terminal && terminal.at > (mark?.at || '') ? terminal : mark;
    const at = ask?.created_at || lastAction?.at || nowIso();
    const by = ask?.author_id || lastAction?.by_id || me?.id || c.owner_id || 'system';
    const value = { flowId: flow.id, version, name: step.stepId, label: step.name, reset, ask: ask?.id || null,
      by: people.get(by)?.name || '', verify: setup.verify };
    await db.run(event + ' SELECT ?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM card_step_events WHERE card_seq = ? AND step_id = ? AND ev = ? AND value = ?)',
      ...args(c.seq, CUT, version, value, by, at), c.seq, STAGE, CUT, JSON.stringify(value));
  }

  async function checkIncluded(c, flow, cut, rows, deployment) {
    if (!deployment?.repo) return;
    const checked = new Set(rows.filter(e => e.ev === CHECK && e.round === cut.seq).map(e => {
      const r = parse(e.value);
      return r.deploy === deployment.sha && r.repo === deployment.repo.url && (r.result !== 'unavailable' || Date.parse(e.at) > Date.now() - 60_000) ? r.join : null;
    }));
    const joins = groups(rows, flow, deployment).waiting
      .filter(x => !x.moved && before(x.join, cut) && !checked.has(x.join.seq)).map(x => x.join);
    if (!joins.length) return;
    const repo = deployment.repo, token = await repoKeyOf(c.project, repo.url).catch(() => '');
    for (let offset = 0; offset < joins.length; offset += 5) {
      await Promise.all(joins.slice(offset, offset + 5).map(async join => {
        const { from, commitSha } = parse(join.value);
        const child = await db.get('SELECT flow_id, snapshot FROM card_flows WHERE card_seq = ?', from);
        const commit = child && parse(child.snapshot).steps?.find(s => s.action === 'commit');
        const part = commit ? await db.get("SELECT sha FROM card_steps WHERE card_seq = ? AND flow_id = ? AND step_id = ? AND status = 'done'", from, child.flow_id, commit.id) : null;
        const sha = SHA.test(commitSha || '') ? commitSha : part?.sha;
        let result = 'missing';
        if (SHA.test(sha || '')) {
          try { result = await includesCommit(repo, sha, deployment.sha, { fetchImpl: gitFetch, token }) ? 'passed' : 'different'; }
          catch { result = 'unavailable'; }
        }
        const value = { join: join.seq, sha: sha || null, repo: repo.url, deploy: deployment.sha, version: deployment.version, result };
        const at = nowIso();
        const minAt = result === 'unavailable' ? new Date(Date.parse(at) - 60_000).toISOString() : '';
        await db.run(event + ' SELECT ?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM card_step_events WHERE card_seq = ? AND step_id = ? AND ev = ? AND round = ? AND value = ? AND at > ?)',
          ...args(c.seq, CHECK, cut.seq, value, 'system', at), c.seq, STAGE, CHECK, cut.seq, JSON.stringify(value), minAt);
      }));
    }
  }

  function groups(rows, flow, deployment) {
    const cuts = cutsOf(rows, flow.id), latest = cuts.at(-1), moved = movedByJoin(rows);
    const movedAt = new Map(rows.filter(e => e.ev === MOVE || e.ev === URGENT_OUT).map(e => [e.round, e.seq]));
    const urgent = new Set(rows.filter(e => e.ev === URGENT_OUT).map(e => e.round));
    const target = cut => rows.filter(e => e.ev === 'collectionTarget' && e.round === cut?.seq).map(e => parse(e.value)).at(-1);
    const reads = (cut, active) => new Map(rows.filter(e => e.ev === CHECK && e.round === cut?.seq).map(e => parse(e.value))
      .filter(r => !active || (r.deploy === active.sha && r.repo === active.repo)).map(r => [r.join, r]));
    const kept = new Set(rows.filter(e => e.ev === KEEP && e.round === latest?.seq).map(e => parse(e.value).join));
    const joins = joinRows(rows), included = new Set(), allocated = new Set();
    const versions = [...new Map(cuts.map(cut => [cut.round, cut])).values()].map(cut => {
      const current = cut.seq === latest.seq;
      const metadata = parse(cut.value);
      const checks = reads(cut, current && deployment ? { sha: deployment.sha, repo: deployment.repo?.url } : target(cut));
      const children = [];
      for (const j of joins) {
        if (allocated.has(j.seq) || !before(j, cut) || (current && urgent.has(j.seq)) || (movedAt.has(j.seq) && movedAt.get(j.seq) < cut.seq)) continue;
        const check = checks.get(j.seq);
        if ((metadata.verify || flow.collection.verify) === 'commit' && check?.result !== 'passed') continue;
        children.push({ join: j, check });
        allocated.add(j.seq);
        if (current) included.add(j.seq);
      }
      return { version: cut.round, at: cut.at, ...metadata, current, children };
    }).reverse();
    const checks = reads(latest, deployment ? { sha: deployment.sha, repo: deployment.repo?.url } : target(latest));
    const waiting = joins.filter(j => !allocated.has(j.seq) && !urgent.has(j.seq)).map(join => {
      const check = checks.get(join.seq), to = moved.get(join.seq);
      const late = cutoffActive(latest, flow, rows) && (!before(join, latest) || ['different', 'missing'].includes(check?.result));
      return { join, check, moved: to, late, kept: kept.has(join.seq) };
    });
    return { latest, versions, waiting, included };
  }

  async function move(c, flow, revision, cut, selected, actor, ctx) {
    let afterSeq = c.seq;
    const creator = { id: c.created_by || actor?.id || 'system', kind: 'system' };
    for (let attempt = 0; attempt < 8 && selected.length; attempt++) {
      const uncut = "NOT EXISTS (SELECT 1 FROM card_step_events e WHERE e.card_seq = c.seq AND e.step_id = '_stage' AND e.ev = 'collectionCut' AND json_extract(e.value, '$.flowId') = ?)";
      let target = await db.get("SELECT c.* FROM cards c JOIN card_flows f ON f.card_seq = c.seq WHERE c.project = ? AND f.flow_id = ? AND c.seq > ? AND " + liveCard + ' AND ' + uncut + ' ORDER BY c.seq LIMIT 1',
        c.project, flow.id, afterSeq, flow.id);
      if (!target) {
        const numbered = hasBatchStart(flow.collection.start), version = cut.round + attempt + 1;
        const template = flow.collection.title || c.title.replace(/\s+v\d+$/, '');
        const title = numbered ? (/\{版號\}/.test(template) ? template.replaceAll('{版號}', String(version)) : template + ' v' + version)
          : flow.collection.title || c.title + ' · 下一版';
        target = await createCardBy(creator, { project: c.project, title,
          ownerId: c.owner_id, reason: '接續 ' + cardKey(c) + ' 的下一張集合卡', requestId: 'collection_next_' + afterSeq,
          initialFlow: { flow, revision, ...(numbered ? { collectionVersion: version } : {}) } });
      }
      const at = nowIso();
      const remaining = [];
      let joined = false;
      for (const { join } of selected) {
        const j = parse(join.value);
        const where = "EXISTS (SELECT 1 FROM card_step_events e WHERE e.card_seq = ? AND e.step_id = ? AND e.ev = ? AND e.round = ? AND e.value = ?)";
        const movement = { to: target.seq, from: j.from };
        const marker = [c.seq, STAGE, MOVE, join.seq, JSON.stringify(movement)];
        const eligible = 'EXISTS (SELECT 1 FROM cards c WHERE c.seq = ? AND ' + liveCard + ' AND ' + uncut + ')';
        const [saved] = await db.batch([
          [event + ' SELECT ?,?,?,?,?,?,?,?,? WHERE ' + eligible + ' AND ' + activeCutSql + ` AND NOT EXISTS (SELECT 1 FROM card_step_events WHERE card_seq = ? AND step_id = ?
              AND ((ev IN (?,?) AND round = ?) OR (ev = ? AND round = ? AND json_extract(value, '$.join') = ?)))`,
            [...args(c.seq, MOVE, join.seq, movement, actor?.id || 'system', at), target.seq, flow.id, ...activeCutArgs(c, cut, flow),
              c.seq, STAGE, MOVE, URGENT_OUT, join.seq, KEEP, cut.seq, join.seq]],
          [event + ' SELECT ?,?,?,?,?,?,?,?,? WHERE ' + where + " AND NOT EXISTS (SELECT 1 FROM card_step_events WHERE card_seq = ? AND step_id = ? AND ev = ? AND json_extract(value, '$.from') = ?)",
            [...args(target.seq, JOIN, null, j, 'system', at), ...marker, target.seq, STAGE, JOIN, j.from]],
          ["UPDATE card_step_events SET value = ? WHERE card_seq = ? AND step_id = ? AND ev = 'stage' AND json_extract(value, '$.to') = ? AND " + where,
            [JSON.stringify({ to: target.seq, joined: true }), j.from, STAGE, c.seq, ...marker]],
          ["INSERT INTO card_links (from_seq, to_seq, kind, created_by, created_at) SELECT ?,?,'related',?,? WHERE " + where + ' ON CONFLICT DO NOTHING',
            [j.from, target.seq, actor?.id || 'system', at, ...marker]]
        ]);
        joined ||= !!saved;
        if (!saved) {
          const current = await eventsOf(db, c.seq);
          const state = groups(current, flow, null);
          if (state.latest?.seq === cut.seq && state.waiting.some(x => x.join.seq === join.seq && x.late && !x.kept && !x.moved)) remaining.push({ join });
        }
      }
      if (joined && hasBatchStart(flow.collection.start)) await after(target, ctx, actor);
      selected = remaining;
      afterSeq = target.seq;
    }
    if (selected.length) throw new ApiError(409, 'COLLECTION_CHANGED', '下一張集合卡剛拍版，請再試一次');
  }

  async function view(c, flow, rows, deployment, steps, ctx, me) {
    const state = groups(rows, flow, deployment);
    const refs = [...new Set(joinRows(rows).map(j => parse(j.value).from).concat(state.waiting.map(j => j.moved).filter(Boolean)))];
    const cards = new Map(refs.length ? (await db.all('SELECT * FROM cards WHERE seq IN (SELECT value FROM json_each(?))', JSON.stringify(refs))).map(c => [c.seq, c]) : []);
    const show = entry => {
      const { from, outputs } = parse(entry.join.value), src = cards.get(from);
      if (!src) return null;
      const to = cards.get(entry.moved);
      return { cardId: cardKey(src), title: src.title, at: entry.join.at, ...(outputs?.length ? { outputs } : {}),
        ...(entry.check ? { check: entry.check } : {}), ...(to ? { movedTo: cardKey(to) } : {}),
        ...(entry.late && !entry.kept && !to ? { needsDecision: flow.collection.late === 'ask' } : {}) };
    };
    const versions = state.versions.map(({ children, ...v }) => ({ ...v, children: children.map(show).filter(Boolean) }));
    const waiting = state.waiting.map(show).filter(Boolean);
    const ready = steps.find(s => s.stepId === flow.collection.stepId);
    const writing = !cutoffActive(state.latest, flow, rows);
    const current = versions[0];
    const start = flow.collection.start;
    const collecting = hasBatchStart(start) && !state.latest ? {
      count: pendingJoins(rows).length, limit: start.count || null, version: batchVersionOf(rows),
      expectedAt: start.schedule ? new Date(nextBatchSlot(start.schedule, Date.parse(nowIso()), false)).toISOString() : null,
      canStart: pendingJoins(rows).length > 0 && await mayStart(ctx, me, c, start),
    } : null;
    return { step: ready?.name || flow.steps.find(s => s.id === flow.collection.stepId)?.name, ...(current ? { current } : {}),
      older: versions.slice(1), waiting, writing, verify: flow.collection.verify,
      nextVersion: current && writing && !rows.some(e => e.ev === 'collectionClosed' && e.round === state.latest.seq)
        ? current.version : (current?.version || 0) + 1,
      ...(deployment ? { deployment: { sha: deployment.sha, version: deployment.version } } : {}),
      ...(collecting ? { collecting } : {}),
      canDecide: me?.kind === 'human' && me.id === flow.collection.askId && !roIn(me, c.project) && waiting.some(x => x.needsDecision) };
  }

  async function sync(c, f, steps, ctx, me, approve, paused) {
    const { flow, v2 } = f;
    if (!flow.collection) return null;
    const resets = resetsOf(v2.events);
    const deployment = flow.collection.verify === 'commit' ? deploymentOf(c, f, steps, approve, resets) : null;
    const start = flow.collection.start;
    let rows = v2.events;
    if (!paused && hasBatchStart(start) && !cutsOf(rows, flow.id).length) {
      const trigger = batchTrigger(start, pendingJoins(rows), Date.parse(nowIso()));
      if (trigger) {
        await recordStart(c, flow, rows, trigger);
        rows = await eventsOf(db, c.seq);
      }
    } else if (!paused && !hasBatchStart(start)) {
      await recordCut(c, f, steps, approve, me, resets);
      rows = await eventsOf(db, c.seq);
    }
    const latest = cutsOf(rows, flow.id).at(-1);
    if (cutoffActive(latest, flow, rows) && !paused) {
      if (deployment) {
        const value = { sha: deployment.sha, repo: deployment.repo?.url || '' };
        const prior = rows.filter(e => e.ev === 'collectionTarget' && e.round === latest.seq).at(-1);
        if (prior?.value !== JSON.stringify(value)) {
          await db.run(event + ' SELECT ?,?,?,?,?,?,?,?,? WHERE COALESCE((SELECT value FROM card_step_events WHERE card_seq = ? AND step_id = ? AND ev = ? AND round = ? ORDER BY seq DESC LIMIT 1), \'\') = ?',
            ...args(c.seq, 'collectionTarget', latest.seq, value, 'system', nowIso()), c.seq, STAGE, 'collectionTarget', latest.seq, prior?.value || '');
        }
        await checkIncluded(c, flow, latest, rows, deployment);
        rows = await eventsOf(db, c.seq);
      }
      if (flow.collection.late === 'move' || hasBatchStart(start)) {
        const late = groups(rows, flow, deployment).waiting.filter(j => j.late && !j.moved
          && (!hasBatchStart(start) || !before(j.join, latest) || deployment?.done));
        if (late.length) {
          await move(c, flow, v2.lock.revision, latest, late, me, ctx);
          rows = await eventsOf(db, c.seq);
        }
      }
    }
    return view(c, flow, rows, deployment, steps, ctx, me);
  }

  async function scope(c, flow) {
    if (!flow?.collection) return null;
    const rows = await eventsOf(db, c.seq);
    const state = groups(rows, flow, null), moved = movedByJoin(rows);
    return new Set(joinRows(rows).filter(j => state.included.has(j.seq) && !moved.has(j.seq)).map(j => parse(j.value).from));
  }

  async function closed(c, f, steps, approve) {
    const { flow, v2 } = f;
    const known = cutsOf(v2.events, flow.id).at(-1);
    if (known && v2.events.some(e => e.ev === 'collectionClosed' && e.round === known.seq)) return;
    const rows = await eventsOf(db, c.seq), batch = groups(rows, flow, null), cut = batch.latest;
    if (!cutoffActive(cut, flow, rows) || rows.some(e => e.ev === 'collectionClosed' && e.round === cut.seq)) return;

    const published = new Map();
    const resetSeq = resetsOf(v2.events).seq;
    // 先記推主分支，再用同一程式庫實際部署的版本覆蓋。跳過的步驟不算發布。
    for (const action of ['pushMain', 'deploy']) {
      for (const s of flow.steps.filter(s => s.action === action)) {
        const done = steps.find(x => x.stepId === s.id && x.status === 'done');
        if (!done) continue;
        const approval = approve(s);
        const targets = approval?.done ? approval.items || [approval] : [];
        const fallback = done.sha || protectSha(flow, s, v2.events, resetSeq);
        const version = VERSION.exec(c.title)?.[0] || VERSION.exec(f.asks.find(m => m.id === approval?.messageId)?.text || '')?.[0];
        for (const item of targets.length ? targets : [{ sha: fallback }]) {
          if (!SHA.test(item.sha || '')) continue;
          const repo = f.repos.find(r => r.url === item.repo) || (f.repos.length === 1 ? f.repos[0] : null);
          const name = repo?.name || s.name;
          published.set(repo?.url || s.id, `${name}${action === 'pushMain' ? '推主分支' : '部署'} ${version ? '版本 ' + version + '、' : ''}SHA ${item.sha}`);
        }
      }
    }
    const moved = movedByJoin(rows);
    const joinIds = [...batch.included].filter(id => !moved.has(id));
    const at = nowIso(), by = c.done_by || 'system';
    const stmts = [
      ['UPDATE card_flows SET revision = revision WHERE card_seq = ?', [c.seq]],
    ];
    if (published.size && joinIds.length) {
      const children = `SELECT DISTINCT child.seq FROM card_step_events j JOIN cards child ON child.seq = CAST(json_extract(j.value, '$.from') AS BIGINT)
        WHERE j.card_seq = ? AND j.seq IN (SELECT value FROM json_each(?)) AND child.project = ?
        AND child.seq != j.card_seq AND child.status NOT IN ('已完成','已封存','已取消')
        AND NOT EXISTS (SELECT 1 FROM card_step_events m WHERE m.card_seq = j.card_seq AND m.step_id = '_stage' AND m.round = j.seq AND m.ev IN ('collectionMove','collectionUrgentOut'))
        AND ${activeCutSql}
        AND NOT EXISTS (SELECT 1 FROM card_step_events e WHERE e.card_seq = j.card_seq AND e.step_id = '_stage' AND e.ev = 'collectionClosed' AND e.round = ?)`;
      const selected = [c.seq, JSON.stringify(joinIds), c.project, ...activeCutArgs(c, cut, flow), cut.seq];
      const line = `隨 ${cardKey(c)}（${[...published.values()].join('；')}）上線，自動結案`;
      const state = JSON.stringify({ column: '已完成', kind: 'done', doneBy: by, doneAt: at, act: 'done', releaseBatch: c.seq });
      stmts.push(
        [`UPDATE cards SET status = status WHERE seq IN (${children})`, selected],
        [`INSERT INTO card_log (card_seq, at, by_id, via, text) SELECT child.seq, ?, 'system', '系統', ? FROM cards child WHERE child.seq IN (${children})`, [at, line, ...selected]],
        [`UPDATE card_flows SET state = ? WHERE card_seq IN (${children})`, [state, ...selected]],
        [`UPDATE cards SET status = '已完成', status_id = NULL, done_by = ?, done_at = ?, updated_at = ?, version = version + 1 WHERE seq IN (${children})`, [by, at, at, ...selected]],
      );
    }
    stmts.push([event + ` SELECT ?,?,?,?,?,?,?,?,? WHERE ${activeCutSql} AND NOT EXISTS
      (SELECT 1 FROM card_step_events WHERE card_seq = ? AND step_id = ? AND ev = 'collectionClosed' AND round = ?)`,
      [...args(c.seq, 'collectionClosed', cut.seq, {}, 'system', at), ...activeCutArgs(c, cut, flow), c.seq, STAGE, cut.seq]]);
    await db.batch(stmts);
    if (published.size && joinIds.length) return db.all(`SELECT child.* FROM cards child JOIN card_flows f ON f.card_seq = child.seq
      WHERE child.seq IN (SELECT CAST(json_extract(j.value, '$.from') AS BIGINT) FROM card_step_events j
        WHERE j.seq IN (SELECT value FROM json_each(?))) AND child.status = '已完成' AND child.done_at = ?
        AND CAST(json_extract(f.state, '$.releaseBatch') AS BIGINT) = ?`, JSON.stringify(joinIds), at, c.seq);
  }

  async function chooseCandidates(c, flow) {
    const rows = await eventsOf(db, c.seq), state = groups(rows, flow, null);
    return { cut: state.latest, waiting: state.waiting.filter(x => x.late && !x.kept && !x.moved) };
  }

  route('POST', '/api/cards/:id/collection/start', async ({ me, ctx, params }) => {
    const c = await card(await cardSeqByKey(params.id, me));
    if (!c || !projectsOf(me).includes(c.project)) throw new ApiError(404, 'NOT_FOUND', '找不到卡片');
    await assertWritable(me, c.project);
    const lock = await db.get('SELECT snapshot FROM card_flows WHERE card_seq = ?', c.seq), flow = parse(lock?.snapshot);
    if (!flow.collection || !await v2On(c.project) || !await mayStart(ctx, me, c, flow.collection.start)) {
      throw new ApiError(403, 'FORBIDDEN', '只有流程指定的人可以手動開始這一批');
    }
    const rows = await db.all('SELECT * FROM card_step_events WHERE card_seq = ? ORDER BY seq', c.seq);
    if (rows.filter(e => ['pause', 'resume'].includes(e.ev)).at(-1)?.ev === 'pause') throw new ApiError(409, 'CARD_PAUSED', '請先繼續這張卡的流程');
    const t = nowIso(), trigger = batchTrigger(flow.collection.start, pendingJoins(rows), Date.parse(t)) || { reason: 'manual', at: t };
    const started = await recordStart(c, flow, rows, trigger, trigger.reason === 'manual' ? me : undefined);
    if (!started && !cutsOf(await eventsOf(db, c.seq), flow.id).length) throw new ApiError(409, 'COLLECTION_EMPTY', '先收一張子卡才可以開始');
    await after(c, ctx, me);
    return { started, at: trigger.at };
  });

  async function tick(now = Date.parse(nowIso())) {
    const rows = await db.all(`SELECT c.*, f.snapshot FROM card_flows f JOIN cards c ON c.seq = f.card_seq
      WHERE ${liveCard} AND json_extract(f.snapshot, '$.collection.start.schedule.time') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM card_step_events e WHERE e.card_seq = c.seq AND e.step_id = ? AND e.ev = ? AND json_extract(e.value, '$.flowId') = f.flow_id)
      AND EXISTS (SELECT 1 FROM card_step_events e WHERE e.card_seq = c.seq AND e.step_id = ? AND e.ev = ?)`, STAGE, CUT, STAGE, JOIN);
    let started = 0;
    for (const c of rows) {
      if (!await v2On(c.project)) continue;
      const flow = parse(c.snapshot), events = await db.all('SELECT * FROM card_step_events WHERE card_seq = ? ORDER BY seq', c.seq);
      if (events.filter(e => ['pause','resume'].includes(e.ev)).at(-1)?.ev === 'pause') continue;
      const trigger = batchTrigger(flow.collection.start, pendingJoins(events), now);
      if (!await recordStart(c, flow, events, trigger)) continue;
      started++;
      await after(c, {}, (await peopleMap({})).get(c.owner_id) || null);
    }
    return started;
  }

  route('GET', '/api/flow-collections/late', async ({ me }) => {
    if (me.kind !== 'human') return { items: [] };
    const projects = projectsOf(me).filter(p => !roIn(me, p));
    if (!projects.length) return { items: [] };
    const rows = await db.all("SELECT c.*, f.snapshot FROM card_flows f JOIN cards c ON c.seq = f.card_seq WHERE c.project IN (SELECT value FROM json_each(?)) AND c.status NOT IN ('已封存','已取消') AND json_extract(f.snapshot, '$.collection.late') = 'ask' AND json_extract(f.snapshot, '$.collection.askId') = ?",
      JSON.stringify(projects), me.id);
    const items = [];
    for (const c of rows) {
      const { cut, waiting } = await chooseCandidates(c, parse(c.snapshot));
      if (!cut || !waiting.length) continue;
      const children = await db.all('SELECT * FROM cards WHERE seq IN (SELECT value FROM json_each(?))', JSON.stringify(waiting.map(j => parse(j.join.value).from)));
      items.push({ cardId: cardKey(c), title: c.title, project: c.project, version: cut.round,
        children: children.map(child => ({ cardId: cardKey(child), title: child.title })) });
    }
    return { items };
  });

  route('POST', '/api/cards/:id/collection/late', async ({ ctx, me, params, req }) => {
    const c = await card(await cardSeqByKey(params.id, me));
    if (!c || !projectsOf(me).includes(c.project)) throw new ApiError(404, 'NOT_FOUND', '找不到卡片');
    await assertWritable(me, c.project);
    const lock = await db.get('SELECT * FROM card_flows WHERE card_seq = ?', c.seq), flow = parse(lock?.snapshot);
    if (me.kind !== 'human' || flow.collection?.late !== 'ask' || flow.collection.askId !== me.id) {
      throw new ApiError(403, 'FORBIDDEN', '只有指定的人可以處理後到的卡');
    }
    const body = await readJson(req);
    if (!['keep', 'move'].includes(body.action) || (body.cards !== undefined && (!Array.isArray(body.cards) || !body.cards.length))) throw invalid('請選擇留下或移到下一張集合卡');
    const { cut, waiting } = await chooseCandidates(c, flow);
    if (!cut || !waiting.length) throw new ApiError(409, 'COLLECTION_CHANGED', '目前沒有待處理的子卡');
    const selected = [];
    const requested = body.cards ? new Set(body.cards) : null;
    for (const item of waiting) {
      const child = requested ? await card(parse(item.join.value).from) : null;
      if (!requested || (child && requested.has(cardKey(child)))) selected.push(item);
    }
    if (!selected.length || (requested && selected.length !== requested.size)) throw new ApiError(409, 'COLLECTION_CHANGED', '子卡已處理，請重新整理');
    if (body.action === 'move') await move(c, flow, lock.revision, cut, selected, me, ctx);
    else await db.batch(selected.map(({ join }) => [event + ' SELECT ?,?,?,?,?,?,?,?,? WHERE ' + activeCutSql + ` AND NOT EXISTS (
      SELECT 1 FROM card_step_events WHERE card_seq = ? AND step_id = ?
      AND ((ev = ? AND round = ? AND json_extract(value, '$.join') = ?) OR (ev = ? AND round = ?)))`,
      [...args(c.seq, KEEP, cut.seq, { join: join.seq }, me.id, nowIso()), ...activeCutArgs(c, cut, flow),
        c.seq, STAGE, KEEP, cut.seq, join.seq, MOVE, join.seq]]));
    return { processed: selected.length };
  });

  return { sync, scope, closed, tick };
}
