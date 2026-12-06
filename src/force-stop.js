// 強制停止：主人在網頁停掉一隻 AI 的接入程式。狀態存 app_settings（不改資料表），停止訊號跟著現有的未讀數回應送，不加輪詢。
const KEY = id => 'forcestop:' + id;
const OLD_AFTER_MS = 30_000;      // 回了停止這麼久還沒收到確認＝舊版接入程式不認得
const BEAT_WAIT_MS = 16 * 60_000; // 沒有即時門鈴時，最慢等一次保底心跳
const LOG_MAX = 20;

export function registerForceStop({ route, db, ApiError, requireHuman, readJson, peopleMap, ring, realtime }) {
  const parse = v => { try { return v ? JSON.parse(v) : null; } catch { return null; } };
  const read = id => db.get('SELECT value FROM app_settings WHERE key = ?', KEY(id));
  const get = async id => parse((await read(id))?.value);
  const all = async () => new Map((await db.all("SELECT key, value FROM app_settings WHERE (key >= 'forcestop:' AND key < 'forcestop;')")).map(r => [r.key.slice(10), parse(r.value)]));
  const logged = (rec, entry) => ({ ...rec, log: [...(rec?.log || []), entry].slice(-LOG_MAX) });
  const iso = ms => (ms ? new Date(ms).toISOString() : null);

  // 心跳與確認可能跟停止或恢復同時到達。只有讀到的紀錄仍是最新版才寫入。
  async function change(id, transition) {
    for (;;) {
      const row = await read(id);
      const current = parse(row?.value);
      const next = transition(current);
      if (next === current) return { record: current, changed: false };
      const value = JSON.stringify(next);
      const result = row
        ? await db.run('UPDATE app_settings SET value = ? WHERE key = ? AND value = ?', value, KEY(id), row.value)
        : await db.run('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING', KEY(id), value);
      if (result.changes) return { record: next, changed: true };
    }
  }

  // 給畫面的狀態：stopping 等它收到／stopped 已停／ignored 停了還在送心跳
  function view(rec, now = Date.now()) {
    if (!rec) return null;
    const state = !rec.on ? null
      : rec.ackAt ? 'stopped'
      : rec.firstBeatAt && now - rec.firstBeatAt > OLD_AFTER_MS ? 'ignored'
      : rec.alive && now - rec.at < BEAT_WAIT_MS ? 'stopping' : 'stopped';
    return { state, at: iso(rec.at), byName: rec.byName || '', beats: rec.beats || 0, waitMin: realtime ? 1 : 15,
      since: iso(rec.ackAt || rec.at), reconnectedAt: iso(rec.reconnectedAt),
      log: (rec.log || []).map(x => ({ ...x, at: iso(x.at) })) };
  }

  // 接入程式與等待腳本查未讀數時呼叫：數它回了幾次停止（確認收到之後就不再寫）
  async function beat(id, rec) {
    if (rec.ackAt) return rec;
    const { record } = await change(id, current => {
      if (!current?.on || current.at !== rec.at || current.ackAt) return current;
      return { ...current, beats: (current.beats || 0) + 1, firstBeatAt: current.firstBeatAt || Date.now() };
    });
    return record;
  }

  async function reconnected(id) {
    const now = Date.now();
    await change(id, rec => rec?.on ? logged({ ...rec, on: false, reconnectedAt: now }, { at: now, kind: 'reconnect' }) : rec);
  }

  async function owned(me, ctx, id) {
    const ai = (await peopleMap(ctx)).get(id);
    if (!ai || ai.kind !== 'ai' || ai.status === 'deleted') throw new ApiError(404, 'NOT_FOUND', '找不到這隻 AI');
    if (ai.owner_id !== me.id) throw new ApiError(403, 'FORBIDDEN', '只有這隻 AI 的主人能強制停止或恢復');
    return ai;
  }

  route('POST', '/api/my-ais/:id/force-stop', async ({ me, params, ctx }) => {
    requireHuman(me);
    const ai = await owned(me, ctx, params.id);
    if (ai.status !== 'active') throw new ApiError(409, 'AI_DISABLED', '這隻 AI 已停用，不用再停。');
    const old = await get(ai.id);
    if (old?.on) return { forceStop: view(old) };
    const now = Date.now();
    const where = await db.get(`SELECT l.name AS pc, j.folder FROM launcher_jobs j JOIN launchers l ON l.id = j.launcher_id WHERE j.ai_id = ? AND j.owner_id = ? AND j.status = 'opened' ORDER BY j.created_at DESC LIMIT 1`, ai.id, me.id);
    const seen = await db.get('SELECT standby_at, last_seen_at FROM participants WHERE id = ?', ai.id);
    const alive = Math.max(seen?.standby_at || 0, seen?.last_seen_at || 0) > now - 20 * 60_000;
    const { record, changed } = await change(ai.id, cur => cur?.on ? cur
      : logged({ ...cur, on: true, at: now, by: me.id, byName: me.name, alive, beats: 0, firstBeatAt: 0, ackAt: 0, reconnectedAt: 0 },
        { at: now, kind: 'stop', byName: me.name, pc: where?.pc || '', folder: where?.folder || '' }));
    if (!changed) return { forceStop: view(record) };
    await db.run('UPDATE participants SET standby_at = 0 WHERE id = ?', ai.id);
    // 平台開的視窗一併立刻關
    await db.run("UPDATE launcher_jobs SET wrap_requested_at = COALESCE(wrap_requested_at, ?), stop_requested_at = COALESCE(stop_requested_at, ?) WHERE ai_id = ? AND owner_id = ? AND status = 'opened' AND window_closed_at IS NULL AND stop_hash IS NOT NULL", now, now, ai.id, me.id);
    ring([ai.id], new Date(now).toISOString(), { forceStop: true }); // 叫接入程式現在就查一次
    return { forceStop: view(record) };
  });

  route('POST', '/api/my-ais/:id/resume', async ({ me, params, ctx, req }) => {
    requireHuman(me);
    const ai = await owned(me, ctx, params.id);
    const way = (await readJson(req).catch(() => ({})))?.way === 'launcher' ? 'launcher' : 'command';
    const now = Date.now();
    const { record } = await change(ai.id, rec => rec?.on
      ? logged({ ...rec, on: false }, { at: now, kind: 'resume', byName: me.name, way }) : rec);
    return { forceStop: view(record) };
  });

  // 接入程式：收到停止、要結束了
  route('POST', '/api/me/force-stop/ack', async ({ me }) => {
    if (me.kind !== 'ai') throw new ApiError(403, 'FORBIDDEN', '只有 AI 的接入程式會回報。');
    const now = Date.now();
    await change(me.id, rec => rec?.on && !rec.ackAt
      ? logged({ ...rec, ackAt: now }, { at: now, kind: 'ack' }) : rec);
    return { ok: true };
  });

  return { get, all, view, beat, reconnected };
}
