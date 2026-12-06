import { readColumns } from './project-board.js';

export function readVisibility(value, invalid) {
  if (!['open', 'review', 'private'].includes(value)) throw invalid('可見度須為 open、review 或 private');
  return value;
}

export function registerProjectTemplates({ route, db, ApiError, invalid, readJson, requireHuman, requireWorkspaceAdmin, canManage, randId, nowIso }) {
  const path = '/api/workspace/project-templates';
  const active = 'workspace_id = ? AND retired_at IS NULL';
  const columns = 'id, name, visibility, statuses_json';
  const view = ({ id, name, visibility, statuses_json }) => ({ id, name, visibility, statuses: JSON.parse(statuses_json) });
  const workspaceOf = me => me.selectedWorkspaceId || me.workspace_id || 'default';
  const notFound = () => new ApiError(404, 'NOT_FOUND', '找不到可用的專案範本');
  const changed = () => new ApiError(409, 'TEMPLATE_CHANGED', '範本已變更，請重新讀取');
  async function get(workspace, id) {
    const row = await db.get(`SELECT ${columns} FROM project_templates WHERE ${active} AND id = ?`, workspace, id);
    if (!row) throw notFound();
    return row;
  }
  function readSpec(body) {
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name || [...name].length > 30 || /[\r\n]/.test(name)) throw invalid('範本名稱須為 1～30 字，不可換行');
    return { name, visibility: readVisibility(body.visibility, invalid), statuses: readColumns(body.statuses, invalid) };
  }
  function checkOriginal(row, expected) {
    const spec = readSpec(expected);
    if (spec.name !== row.name || spec.visibility !== row.visibility || JSON.stringify(spec.statuses) !== row.statuses_json) throw changed();
  }

  route('GET', path, async ({ me }) => {
    requireHuman(me);
    const rows = await db.all(`SELECT ${columns} FROM project_templates WHERE ${active} ORDER BY name, id`, workspaceOf(me));
    return { items: rows.map(view), canManage: canManage(me) };
  });
  route('GET', path + '/:id', async ({ me, params }) => {
    requireHuman(me);
    return view(await get(workspaceOf(me), params.id));
  });
  route('POST', path, async ({ ctx, me, req }) => {
    await requireWorkspaceAdmin(ctx, me, '管理專案範本');
    const spec = readSpec(await readJson(req)), id = randId('pt');
    await db.run('INSERT INTO project_templates (id, workspace_id, name, visibility, statuses_json) VALUES (?,?,?,?,?)',
      id, workspaceOf(me), spec.name, spec.visibility, JSON.stringify(spec.statuses));
    return { __status: 201, id, ...spec };
  });
  route('PUT', path + '/:id', async ({ ctx, me, req, params }) => {
    await requireWorkspaceAdmin(ctx, me, '管理專案範本');
    const workspace = workspaceOf(me), body = await readJson(req);
    const row = await get(workspace, params.id), next = readSpec(body);
    checkOriginal(row, body.expected);
    const { changes } = await db.run(`UPDATE project_templates SET name = ?, visibility = ?, statuses_json = ?
      WHERE ${active} AND id = ? AND name = ? AND visibility = ? AND statuses_json = ?`,
    next.name, next.visibility, JSON.stringify(next.statuses), workspace, row.id, row.name, row.visibility, row.statuses_json);
    if (!changes) throw changed();
    return { id: row.id, ...next };
  });
  route('DELETE', path + '/:id', async ({ ctx, me, req, params }) => {
    await requireWorkspaceAdmin(ctx, me, '管理專案範本');
    const workspace = workspaceOf(me), row = await get(workspace, params.id);
    checkOriginal(row, (await readJson(req)).expected);
    const { changes } = await db.run(`UPDATE project_templates SET retired_at = ?
      WHERE ${active} AND id = ? AND name = ? AND visibility = ? AND statuses_json = ?`,
    nowIso(), workspace, row.id, row.name, row.visibility, row.statuses_json);
    if (!changes) throw changed();
    return { ok: true };
  });
}
