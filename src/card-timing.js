import '../public/card-timing.js';

const { cardTiming, aggregate, concurrency, time, closed } = globalThis.AigileCardTiming;
const DAY = 86_400_000;
const iso = value => new Date(value).toISOString();
const TYPES = new Set(['工作', '阻塞', '決策']);

export function registerCardTiming({ db, route, projectsOf, peopleMap, isLead, cardKey, ApiError, invalid }) {
  const projectCache = new Map();

  function filters(url) {
    const days = Number(url.searchParams.get('days') || 30);
    const flow = url.searchParams.get('flow') || '';
    const type = url.searchParams.get('type') || '';
    if (![7, 30, 90].includes(days)) throw invalid('期間只能用最近 7、30 或 90 天');
    if (flow.length > 120 || (type && !TYPES.has(type))) throw invalid('流程或卡片類型篩選無效');
    return { days, flow, type };
  }

  async function cohort(project, since, actor = null, flow = '', type = '') {
    const actorFilter = actor ? `AND EXISTS (SELECT 1 FROM card_log l WHERE l.card_seq = c.seq AND l.via IN ('認領', '交接')
      AND l.via = '認領' AND l.by_id = ?)` : '';
    const cards = await db.all(`SELECT c.seq, c.project, c.proj_no, c.title, c.type, c.status, c.created_at, c.done_at, c.verified_at, c.updated_at,
      f.flow_id, f.snapshot, f.state FROM cards c LEFT JOIN card_flows f ON f.card_seq = c.seq
      WHERE c.project = ? AND c.updated_at >= ? AND c.type IN ('工作', '阻塞', '決策')
      ${flow ? 'AND f.flow_id = ?' : ''} ${type ? 'AND c.type = ?' : ''} ${actorFilter}
      ORDER BY c.updated_at DESC, c.seq DESC`,
    project, iso(since), ...(flow ? [flow] : []), ...(type ? [type] : []), ...(actor ? [actor] : []));
    return cards;
  }

  function readSnapshot(value) {
    try { return JSON.parse(value) || {}; } catch { return {}; }
  }

  async function evidence(cards, now) {
    if (!cards.length) return [];
    const ids = JSON.stringify(cards.map(card => card.seq));
    const [logs, steps] = await Promise.all([
      db.all('SELECT card_seq, at, by_id, via, text FROM card_log WHERE card_seq IN (SELECT value FROM json_each(?)) ORDER BY card_seq, id', ids),
      db.all('SELECT card_seq, flow_id, step_id, status, at FROM card_steps WHERE card_seq IN (SELECT value FROM json_each(?)) ORDER BY card_seq, at', ids),
    ]);
    const group = rows => {
      const byCard = new Map();
      for (const row of rows) {
        if (!byCard.has(row.card_seq)) byCard.set(row.card_seq, []);
        byCard.get(row.card_seq).push(row);
      }
      return byCard;
    };
    const logsByCard = group(logs), stepsByCard = group(steps);
    return cards.map(row => {
      const flow = readSnapshot(row.snapshot), state = readSnapshot(row.state);
      const status = new Map((stepsByCard.get(row.seq) || []).filter(step => step.flow_id === row.flow_id).map(step => [step.step_id, step]));
      const operations = (flow.steps || []).map(step => ({ ...step, ...status.get(step.id) }));
      const card = { cardId: cardKey(row), title: row.title, status: state.column || row.status, createdAt: row.created_at, doneAt: row.done_at,
        verifiedAt: row.verified_at, lastAt: row.updated_at, step: state.stepName || '', currentStepId: state.stepId,
        flowId: row.flow_id, flowName: flow.name || '',
        steps: operations, log: logsByCard.get(row.seq) || [] };
      return { ...card, timing: cardTiming(card, now) };
    });
  }

  function belongs(card, from, to) {
    const at = time(closed.has(card.status) ? card.doneAt : card.lastAt);
    return at !== null && at >= from && at < to;
  }

  function claimIntervals(card, actor, start, end) {
    const result = [];
    let began = null;
    for (const log of card.log) {
      const closes = log.via === '交接' || log.via === '認領';
      if (!closes) continue;
      if (began !== null) result.push({ from: Math.max(start, began), to: Math.min(end, time(log.at) ?? end) });
      began = log.via === '認領' && log.by_id === actor ? time(log.at) : null;
    }
    if (began !== null && (!closed.has(card.status) || time(card.doneAt) !== null)) {
      result.push({ from: Math.max(start, began), to: Math.min(end, time(card.doneAt) ?? end) });
    }
    return result.filter(interval => interval.from < interval.to);
  }

  route('GET', '/api/projects/:id/card-timing', async ({ me, params, url }) => {
    if (!projectsOf(me).includes(params.id)) throw new ApiError(404, 'NOT_FOUND', '找不到這個專案');
    const { days, flow, type } = filters(url), now = Date.now();
    const key = JSON.stringify([params.id, days, flow, type]);
    const cached = projectCache.get(key);
    if (cached && now - cached.at < 3600_000) return cached.payload;
    const start = now - days * DAY, previous = start - days * DAY;
    const cards = await cohort(params.id, previous, null, flow, type);
    const detailed = await evidence(cards, now);
    const current = detailed.filter(card => belongs(card, start, now + 1));
    const earlier = detailed.filter(card => belongs(card, previous, start));
    const stuck = current.filter(card => !closed.has(card.status) && card.step && time(card.createdAt) !== null)
      .sort((a, b) => time(a.createdAt) - time(b.createdAt)).slice(0, 5).map(({ cardId, title, step }) => ({ cardId, title, step }));
    const flows = [...new Map(detailed.filter(card => card.flowId).map(card => [card.flowId, { id: card.flowId, name: card.flowName || card.flowId }])).values()];
    const payload = { days, from: iso(start), until: iso(now), current: aggregate(current), previous: aggregate(earlier), stuck, flows };
    if (projectCache.size >= 30) projectCache.delete(projectCache.keys().next().value);
    projectCache.set(key, { at: now, payload });
    return payload;
  });

  route('GET', '/api/participants/:id/card-timing', async ({ ctx, me, params, url }) => {
    const ai = (await peopleMap(ctx, [params.id])).get(params.id);
    const project = url.searchParams.get('project');
    if (me.kind !== 'human' || ai?.kind !== 'ai' || !projectsOf(me).includes(project) || !projectsOf(ai).includes(project)) {
      throw new ApiError(404, 'NOT_FOUND', '找不到可查看的 AI 統計');
    }
    if (ai.owner_id !== me.id && !await isLead(me, project)) throw new ApiError(403, 'FORBIDDEN', '只有 AI 主人與專案負責人能查看');
    const { days } = filters(url), now = Date.now(), start = now - days * DAY;
    const cards = await cohort(project, start, ai.id);
    const detailed = await evidence(cards, now);
    const all = detailed.map(card => ({ card, intervals: claimIntervals(card, ai.id, start, now) })).filter(item => item.intervals.length);
    const concurrent = concurrency(all.flatMap(item => item.intervals));
    const items = all.map(({ card, intervals }) => {
      const overlap = all.filter(other => other.card !== card && intervals.some(range => other.intervals.some(interval => range.from < interval.to && interval.from < range.to)));
      return { cardId: card.cardId, title: card.title, status: card.status, timing: card.timing, concurrent: overlap.map(other => ({ cardId: other.card.cardId, title: other.card.title })) };
    });
    return { name: ai.name, days, from: iso(start), until: iso(now), current: aggregate(items, true), concurrent, items };
  });
}
