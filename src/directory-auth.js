const MAX_AGE = 15 * 60_000;
const CHECK_MS = 60_000;

export function createDirectoryAccess({ directory, db, route, ApiError, invalid, readJson, requireHuman, isPlatformAdmin,
  requireReauth, tokenKey, newToken, nowIso, auditEvent, invalidatePeople, dropPerson }) {
  const enabled = !!directory;
  const unavailable = () => new ApiError(503, 'DIRECTORY_UNAVAILABLE', '公司目錄暫時無法使用');
  const notAdmitted = () => new ApiError(403, 'DIRECTORY_INVITE_REQUIRED', '此公司身分尚未獲准入，請聯絡工作區管理員');
  const linked = id => db.get('SELECT * FROM directory_identities WHERE participant_id = ?', id);

  async function checkHttp(req) {
    if (!enabled) throw unavailable();
    if (new URL(req.url).protocol !== 'https:' && !directory.allowInsecureHttp) throw new ApiError(403, 'HTTPS_REQUIRED', '公司登入需要 HTTPS');
  }
  async function verifyIdentity(body, req) {
    await checkHttp(req);
    const login = typeof body.username === 'string' ? body.username.trim() : '', password = body.password;
    if (!login || login.length > 256 || typeof password !== 'string' || !password || password.length > 1024) return null;
    try { return await directory.verify({ login, password }); }
    catch { throw unavailable(); }
  }
  async function inviteRecipient(value, req) {
    await checkHttp(req);
    const login = typeof value === 'string' ? value.trim() : '';
    if (!login || login.length > 256) throw invalid('請提供公司登入名稱');
    let identity;
    try { identity = await directory.lookupByLogin(login); } catch { throw unavailable(); }
    if (!identity?.enabled) throw new ApiError(404, 'NOT_FOUND', '找不到啟用的公司身分');
    return { scope: directory.scope, id: identity.id };
  }
  async function verify(body, req, restoreOwner) {
    const identity = await verifyIdentity(body, req);
    if (!identity) return null;
    const row = await db.get('SELECT * FROM directory_identities WHERE scope = ? AND directory_id = ?', directory.scope, identity.id);
    if (!row) throw notAdmitted();
    if (restoreOwner && row.participant_id !== restoreOwner) {
      throw new ApiError(503, 'RESTORE_IN_PROGRESS', '資料還原中，僅匯入的操作者能登入');
    }
    const { changes } = await db.run('UPDATE directory_identities SET confirmed_at = ?, disabled_at = NULL WHERE scope = ? AND directory_id = ?',
      Date.now(), row.scope, row.directory_id);
    if (!changes) throw notAdmitted();
    return db.get("SELECT * FROM participants WHERE id = ? AND kind = 'human' AND status = 'active'", row.participant_id);
  }

  route('GET', '/api/platform/directory-identity', async ({ me, req, url }) => {
    requireHuman(me);
    if (!isPlatformAdmin(me)) throw new ApiError(403, 'NOT_ADMIN', '只有平台管理員能查公司身分');
    await requireReauth(me);
    await checkHttp(req);
    const login = (url.searchParams.get('login') || '').trim();
    if (!login || login.length > 256) throw invalid('請提供公司登入名稱');
    let identity;
    try { identity = await directory.lookupByLogin(login); } catch { throw unavailable(); }
    if (!identity?.enabled) throw new ApiError(404, 'NOT_FOUND', '找不到啟用的公司身分');
    return { id: identity.id, displayName: identity.displayName };
  });
  route('PUT', '/api/participants/:id/directory-identity', async ({ me, req, params }) => {
    requireHuman(me);
    if (!isPlatformAdmin(me)) throw new ApiError(403, 'NOT_ADMIN', '只有平台管理員能連結公司身分');
    await requireReauth(me);
    await checkHttp(req);
    const { directoryId } = await readJson(req);
    if (typeof directoryId !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(directoryId)) throw invalid('請選擇有效的公司身分');
    const participant = await db.get("SELECT id FROM participants WHERE id = ? AND status = 'active' AND kind = 'human'", params.id);
    if (!participant) throw new ApiError(404, 'NOT_FOUND', '找不到成員');
    let identity;
    try { identity = await directory.lookupById(directoryId); } catch { throw unavailable(); }
    if (!identity?.enabled) throw new ApiError(404, 'NOT_FOUND', '找不到啟用的公司身分');
    const prior = await linked(participant.id);
    if (prior && (prior.directory_id !== identity.id || prior.scope !== directory.scope)) {
      throw new ApiError(409, 'DIRECTORY_ALREADY_LINKED', '這個帳號已有公司身分');
    }
    try {
      await db.batch([
        ['INSERT INTO directory_identities (scope, directory_id, participant_id, display_name, confirmed_at) VALUES (?,?,?,?,?)',
          [directory.scope, identity.id, participant.id, identity.displayName, Date.now()]],
        ['INSERT INTO audit_log (workspace_id, actor_id, action, target_id, detail, at) VALUES (?, ?, ?, ?, ?, ?)',
          ['default', me.id, 'directory.link', participant.id, '{}', nowIso()]],
      ]);
    } catch (error) {
      if (error.code === '23505' || /unique constraint/i.test(error.message)) {
        const existing = await linked(participant.id);
        if (existing?.directory_id === identity.id && existing.scope === directory.scope) {
          return { ok: true, participantId: participant.id, displayName: identity.displayName };
        }
        throw new ApiError(409, 'DIRECTORY_ALREADY_LINKED', '這個公司身分已經連結');
      }
      throw error;
    }
    const result = await linked(participant.id);
    if (result?.directory_id !== identity.id) throw new ApiError(409, 'DIRECTORY_ALREADY_LINKED', '這個公司身分已經連結');
    return { ok: true, participantId: participant.id, displayName: identity.displayName };
  });

  async function checkActor(actor, provider) {
    if (!enabled && provider !== 'directory') return;
    const reference = await linked(actor.kind === 'ai' ? actor.owner_id : actor.id);
    if (reference?.disabled_at) throw new ApiError(401, 'DIRECTORY_DISABLED', '公司帳號的存取已撤銷');
    if (provider === 'directory' && (!enabled || !reference || reference.scope !== directory.scope || Date.now() - Number(reference.confirmed_at) >= MAX_AGE)) {
      throw new ApiError(401, 'DIRECTORY_REAUTH_REQUIRED', '公司登入須重新確認');
    }
  }
  async function refresh() {
    if (!enabled) return 0;
    const rows = await db.all(`SELECT * FROM directory_identities WHERE scope = ? AND checked_at <= ?
      ORDER BY checked_at, participant_id LIMIT 25`, directory.scope, Date.now() - CHECK_MS);
    for (const row of rows) {
      const now = Date.now();
      const { changes } = await db.run('UPDATE directory_identities SET checked_at = ? WHERE scope = ? AND directory_id = ? AND checked_at = ?',
        now, row.scope, row.directory_id, row.checked_at);
      if (!changes) continue;
      let result;
      try { result = await directory.lookupById(row.directory_id); } catch { continue; }
      if (result?.enabled) {
        await db.run('UPDATE directory_identities SET confirmed_at = ?, disabled_at = NULL WHERE scope = ? AND directory_id = ?', now, row.scope, row.directory_id);
        continue;
      }
      if (row.disabled_at) continue;
      const id = row.participant_id;
      const targets = await db.all("SELECT id FROM participants WHERE id = ? OR (kind = 'ai' AND owner_id = ?) ORDER BY id", id, id);
      const rotates = await Promise.all(targets.map(async p => ['UPDATE participants SET token = ?, token_expires_at = 1 WHERE id = ?',
        [await tokenKey(newToken()), p.id]]));
      await db.batch([
        ['UPDATE directory_identities SET disabled_at = ? WHERE scope = ? AND directory_id = ? AND disabled_at IS NULL', [now, row.scope, row.directory_id]],
        ['UPDATE devices SET revoked_at = ? WHERE participant_id = ? AND revoked_at IS NULL', [now, id]],
        ['UPDATE invites SET revoked_at = ? WHERE participant_id = ? AND revoked_at IS NULL AND used_at IS NULL', [now, id]],
        ['DELETE FROM pair_codes WHERE participant_id = ?', [id]],
        ...rotates,
        auditEvent({ id: null }, 'directory.revoke', id),
      ]);
      invalidatePeople();
      for (const target of targets) dropPerson(target.id);
    }
    return rows.length;
  }

  return { enabled, scope: directory?.scope, verify, verifyIdentity, inviteRecipient, linked, checkActor, refresh };
}
