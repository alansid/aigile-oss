import { ROLES } from './roles.js';
const ACTIONS = ['develop', 'commit', 'pushBranch', 'review', 'ux', 'integrate', 'pushMain', 'migrate', 'deploy', 'close', 'custom'];
const BATCH = new Set(['integrate', 'pushMain', 'migrate', 'deploy']);
const PROTECTED = new Set(['pushMain', 'migrate', 'deploy']);
const ORDER = ['commit', 'pushBranch', 'pushMain', 'migrate', 'deploy'];
// 內建動作（平台給的腳本）只能從清單選、不開放自由填指令；完成由平台依結果判斷，不能手動標
export const BUILTIN_COMPLETION = ['diffUploaded'];
const COMPLETION = ['manual', 'reviewPassed', 'acceptancePassed', 'testsPassed', 'shaReported', 'releaseVerified', ...BUILTIN_COMPLETION];
const SKIP = ['never', 'noUiChanges', 'noDbChanges'];

export function emptyWorkflow(project) {
  return { project, revision: 0, mode: 'auto', flows: [], repositories: [] };
}

export function selectWorkflow(definition, type, emergency = false) {
  if (definition.mode !== 'configured') return null;
  const flows = definition.flows.filter(flow => flow.emergency === emergency);
  return flows.find(flow => flow.cardTypes.includes(type)) || flows.find(flow => flow.isDefault) || null;
}

export function validateWorkflow(input, { projectName, humans, members, roles, repositoryUrls, families = new Map(), retired = [], invalid }) {
  function requireValue(condition, message) {
    if (!condition) throw invalid(message);
  }
  function string(value, max = 100) {
    requireValue(typeof value === 'string' && value.trim() && value.trim().length <= max, 'Invalid workflow name or identifier');
    return value.trim();
  }
  function id(value) {
    requireValue(typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value), 'Invalid stable ID');
    return value;
  }
  function list(value, max) {
    requireValue(Array.isArray(value) && value.length <= max, 'Invalid workflow list');
    return value;
  }
  function unique(values) {
    requireValue(new Set(values).size === values.length, 'Duplicate workflow entry');
    return values;
  }
  function one(value, choices) {
    requireValue(choices.includes(value), 'Unknown workflow option');
    return value;
  }
  function bool(value) {
    requireValue(typeof value === 'boolean', 'Expected a boolean');
    return value;
  }
  const object = value => requireValue(value && typeof value === 'object' && !Array.isArray(value), 'Expected a workflow object');
  object(input);
  const mode = one(input.mode, ['auto', 'configured']);
  const mapped = new Set();
  const flows = list(input.flows, 40).map(flow => {
    object(flow);
    const flowId = id(flow.id);
    const emergency = bool(flow.emergency);
    const isDefault = bool(flow.isDefault);
    const cardTypes = unique(list(flow.cardTypes, 50).map(x => string(x)));
    for (const type of [...cardTypes, ...(isDefault ? [null] : [])]) {
      const key = JSON.stringify([emergency, type]);
      requireValue(!mapped.has(key), 'Card type or default matches multiple workflows');
      mapped.add(key);
    }
    const entries = list(flow.steps, 80);
    entries.forEach(object);
    const hasReview = entries.some(s => s.action === 'review');
    const authors = new Set(entries.filter(s => s.action === 'develop' && s.assignee?.kind === 'person').map(s => s.assignee.id));
    let lastRank = -1;
    const steps = flow.steps.map(step => {
      const stepId = id(step.id);
      requireValue(!retired.includes(flowId + '/' + stepId), 'Retired step ID cannot be reused');
      const action = one(step.action, ACTIONS);
      const rank = ORDER.indexOf(action);
      if (rank >= 0) {
        requireValue(rank > lastRank, 'Invalid system step order');
        lastRank = rank;
      }
      const a = step.approval;
      requireValue(a && step.assignee, 'Missing approval or assignee');
      const required = bool(a.required) || (!hasReview && action === 'commit');
      if (PROTECTED.has(action) && !required) {
        requireValue(!emergency && input.confirmProjectName === projectName, 'Human approval requires project-name confirmation and is mandatory in emergencies');
      }
      const eligibleIds = unique(list(a.eligibleIds, 500).map(x => string(x)));
      requireValue(eligibleIds.every(x => humans.has(x)), 'Approval requires active human project members');
      const allowAuthor = bool(a.allowAuthor);
      const onlyAuthor = members.size === 1 && !allowAuthor;
      const authorEligible = x => allowAuthor || !authors.has(x);
      const pool = onlyAuthor ? 0 : (eligibleIds.length ? eligibleIds : [...humans]).filter(authorEligible).length;
      requireValue(Number.isInteger(a.count) && a.count >= 1 && (!required || a.count <= pool), 'Insufficient eligible human approvers');
      const assignee = { kind: one(step.assignee.kind, ['role', 'person']), id: string(step.assignee.id) };
      requireValue((assignee.kind === 'person' ? members : roles).has(assignee.id), 'Unknown project assignee');
      let pass;
      if (action === 'review' || action === 'ux') {
        const requested = step.pass || { count: 1, minHumans: 0, eligibleIds: [] };
        const eligible = unique(list(requested.eligibleIds, 500).map(x => string(x)));
        requireValue(eligible.every(x => members.has(x)), 'Unknown reviewer');
        const candidates = onlyAuthor ? [] : (eligible.length ? eligible : [...members]).filter(authorEligible);
        const capacity = new Set(candidates.map(x => families.get(x) || x)).size;
        requireValue(Number.isInteger(requested.count) && requested.count >= 1 && requested.count <= capacity, 'Insufficient eligible reviewers');
        requireValue(Number.isInteger(requested.minHumans) && requested.minHumans >= 0 && requested.minHumans <= requested.count && requested.minHumans <= candidates.filter(x => humans.has(x)).length, 'Insufficient human reviewers');
        pass = { count: requested.count, minHumans: requested.minHumans, eligibleIds: eligible };
      }
      return { ...(pass ? { pass } : {}), id: stepId, name: string(step.name), action, scope: BATCH.has(action) ? 'batch' : 'card',
        dependsOn: unique(list(step.dependsOn, 80).map(id)), assignee, completion: one(step.completion, COMPLETION),
        skipWhen: one(step.skipWhen, SKIP), approval: { required, count: a.count, allowAuthor, eligibleIds } };
    });
    unique(steps.map(s => s.id));
    const byId = new Map(steps.map(s => [s.id, s]));
    const visiting = new Set(), visited = new Set();
    function visit(key) {
      if (visited.has(key)) return;
      requireValue(byId.has(key) && !visiting.has(key), 'Unknown prerequisite or dependency cycle');
      visiting.add(key);
      for (const dep of byId.get(key).dependsOn) visit(dep);
      visiting.delete(key);
      visited.add(key);
    }
    for (const step of steps) visit(step.id);
    return { id: flowId, name: string(flow.name), emergency, isDefault, cardTypes, steps };
  });
  unique(flows.map(f => f.id));
  const repositories = list(input.repositories, 50).map(repo => {
    object(repo);
    requireValue(repositoryUrls.has(repo.url), 'Unknown project repository');
    return { url: repo.url, canPushBranch: bool(repo.canPushBranch), diffSource: one(repo.diffSource, ['git', 'local', 'none']),
      allowContent: bool(repo.allowContent), visibility: one(repo.visibility, ['lines', 'summary', 'local']) };
  });
  unique(repositories.map(r => r.url));
  return { mode, flows, repositories };
}
export function registerWorkflow({ route, db, getJson, projectsOf, isManager, assertWritable, peopleMap, roleDefsMap, reposMap, nameOf, readJson, invalid, ApiError, roIn, roleNamesIn = p => [p.role_key, p.role].filter(Boolean), memberReady = async () => {}, createMessage, nowIso }) {
  const path = '/api/projects/:id/workflow';
  const key = project => 'workflow:' + project;
  async function read(project) {
    const stored = await getJson(key(project));
    return stored?.definition || emptyWorkflow(project);
  }
  const member = (me, project) => {
    if (!projectsOf(me).includes(project)) throw new ApiError(403, 'FORBIDDEN', 'Project membership required');
  };
  async function reviewFamilies(project) {
    const reviewSettings = (await getJson('review'))?.[project] || {};
    const families = new Map();
    if (reviewSettings.differ === 'vendor' || (!reviewSettings.differ && reviewSettings.diffTool)) {
      for (const row of await db.all('SELECT ai_id, tool FROM skill_syncs')) if (row.tool) families.set(row.ai_id, row.tool);
    }
    return families;
  }
  route('GET', path, async ({ me, params, ctx }) => {
    member(me, params.id);
    await memberReady(); // 唯讀名單要先載入
    const families = await reviewFamilies(params.id);
    const eligible = [...(await peopleMap(ctx)).values()].filter(p =>
      p.status === 'active' && ['human','ai'].includes(p.kind) && projectsOf(p).includes(params.id) && !roIn(p, params.id));
    return { ...await read(params.id), reviewCandidates: eligible.map(p => ({
      id: p.id, human: p.kind === 'human', family: families.get(p.id) || p.id
    })) };
  });
  route('PUT', path, async ({ me, params, req, ctx }) => {
    const project = params.id;
    member(me, project);
    await assertWritable(me, project);
    if (roIn(me, project) || !await isManager(ctx, me, project)) throw new ApiError(403, 'FORBIDDEN', 'Only a project manager can change the workflow');
    const input = await readJson(req);
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid('Expected a workflow object');
    await memberReady();
    const row = await db.get('SELECT value FROM app_settings WHERE key=?', key(project));
    const store = row ? JSON.parse(row.value) : null;
    const old = store?.definition || emptyWorkflow(project);
    const conflict = () => new ApiError(409, 'REVISION_CONFLICT', 'Workflow changed. Reload before saving.');
    if (input.baseRevision !== old.revision) throw conflict();
    const people = [...(await peopleMap(ctx)).values()].filter(p => p.status === 'active' && ['human','ai'].includes(p.kind) && projectsOf(p).includes(project));
    const members = new Set(people.filter(p => !roIn(p, project)).map(p => p.id));
    const humans = new Set(people.filter(p => p.kind === 'human' && !roIn(p, project)).map(p => p.id));
    const roles = new Set([...ROLES.map(r => r.key), ...people.flatMap(p => roleNamesIn(p, project)), ...((await roleDefsMap())[project] || []).filter(r => r.status !== 'disabled').map(r => r.key)].filter(Boolean));
    const repositoryUrls = new Set(((await reposMap())[project]?.items || []).map(repo => repo.url));
    const retired = new Set(store?.retired || []);
    const families = await reviewFamilies(project);
    const data = validateWorkflow(input, { projectName: nameOf(project), members, humans, roles, repositoryUrls, families, retired: [...retired], invalid });
    const ids = flows => flows.flatMap(f => f.steps.map(s => f.id + '/' + s.id));
    const live = new Set(ids(data.flows));
    for (const id of ids(old.flows)) if (!live.has(id)) retired.add(id);
    const definition = { project, revision: old.revision + 1, ...data };
    const at = nowIso();
    const changeId = crypto.randomUUID();
    const value = JSON.stringify({ definition, retired: [...retired], changeId });
    const write = old.revision
      ? ['UPDATE app_settings SET value=? WHERE key=? AND value=?', [value, key(project), row.value]]
      : ['INSERT INTO app_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING', [key(project), value]];
    const [saved] = await db.batch([write, [
      'INSERT INTO project_events(project_id,at,actor_id,text) SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM app_settings WHERE key=? AND value=?)',
      [project, at, me.id, '流程設定 v' + definition.revision, key(project), value]
    ]]);
    if (!saved) throw conflict();
    await createMessage(ctx, me, { project, text: '[通知] ' + me.name + ' 已更新專案流程（v' + definition.revision + '）。', audience: 'all', replyFrom: [], requestId: 'workflow_' + project + '_' + definition.revision });
    return definition;
  });
  async function forProjects(projects) {
    const definitions = Object.fromEntries(projects.map(p => [p, emptyWorkflow(p)]));
    for (const row of await db.all("SELECT key,value FROM app_settings WHERE key >= 'workflow:' AND key < 'workflow;'")) {
      const project = row.key.slice('workflow:'.length);
      if (Object.hasOwn(definitions, project)) definitions[project] = JSON.parse(row.value).definition;
    }
    return definitions;
  }
  return { read, forProjects };
}
