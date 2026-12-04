const encoder = new TextEncoder(), decoder = new TextDecoder();
const MASK = '••••', REQUEST_LIMIT = 8192, RESPONSE_LIMIT = 4096;
export const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

const secretKey = /^(?:authorization|proxy[-_]?authorization|(?:set[-_]?)?cookie|password|passwd|secret|client[-_]?secret|token|access[-_]?token|refresh[-_]?token|api[-_]?key|key|signature|x[-_]aigile[-_]signature)$/i;
const maskCallback = text => text.replace(/(\/api\/flow-callback\/run_[\w-]+\/)[0-9a-f]{64}/gi, '$1' + MASK);
const limited = (text, bytes) => {
  const encoded = encoder.encode(text);
  return encoded.length <= bytes ? text : decoder.decode(encoded.subarray(0, bytes)) + '…';
};

export function deliveryMask(secrets = []) {
  const values = [...new Set(secrets.filter(Boolean).flatMap(secret => [secret, encodeURIComponent(secret)]))].sort((a, b) => b.length - a.length);
  const maskString = input => {
    let value = input;
    for (const secret of values) value = value.replaceAll(secret, MASK);
    return maskCallback(value)
      .replace(/\b(?:Bearer|Basic)\s+(?:••••|[^\s,;"'<>]+)/gi, MASK)
      .replace(/\b(authorization|cookie|password|passwd|secret|token|api[_-]?key|signature)["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;&<>]+)/gi, '$1=' + MASK);
  };
  function structured(value, depth = 0) {
    if (depth > 30) return MASK;
    if (typeof value === 'string') return maskString(value);
    if (Array.isArray(value)) return value.map(x => structured(x, depth + 1));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [maskString(k), secretKey.test(k) ? MASK : structured(v, depth + 1)]));
    return value;
  }
  return { structured, text: maskString };
}

export async function captureDeliveryResponse(response, mask) {
  if (!response.body) return '';
  const reader = response.body.getReader(), buffer = new Uint8Array(RESPONSE_LIMIT + 1);
  let used = 0;
  try {
    while (used < buffer.length) {
      const { value, done } = await reader.read();
      if (done) break;
      const part = value.subarray(0, buffer.length - used);
      buffer.set(part, used);
      used += part.length;
    }
  } catch {
    return '（未能讀取回應內容）';
  } finally {
    await reader.cancel().catch(() => {});
  }
  // 不保留遭截斷的前綴，以免存到跨邊界且尚未能遮蔽的秘密。
  if (used > RESPONSE_LIMIT) return '（對方的回應超過 4 KB）';
  const content = decoder.decode(buffer.subarray(0, used));
  let safe;
  try { safe = JSON.stringify(mask.structured(JSON.parse(content))); }
  catch { safe = mask.text(content); }
  return limited(safe, RESPONSE_LIMIT);
}

export function deliveryRequest({ method, url, headers, payload, mask }) {
  const safeBody = mask.structured(payload), json = JSON.stringify(safeBody);
  const bodyTooLong = encoder.encode(json).length > REQUEST_LIMIT;
  return {
    request: {
      method, url,
      headers: Object.fromEntries(Object.entries(headers).map(([key, value]) => [key, ['Content-Type', 'X-Aigile-Run', 'X-Aigile-Timestamp'].includes(key) ? value : MASK])),
      body: bodyTooLong ? '（送出的內容超過 8 KB）' : safeBody,
    },
    replayable: !bodyTooLong && json === JSON.stringify(payload),
  };
}

export function renderDeliveryJson(template, values) {
  const rendered = template.replace(/"(?:[^"\\]|\\[\s\S])*"|\{\{\s*([a-z]+)\s*\}\}/g, (token, bare) => {
    if (bare) return JSON.stringify(values[bare] ?? '');
    return JSON.stringify(JSON.parse(token).replace(/\{\{\s*([a-z]+)\s*\}\}/g, (_, name) => String(values[name] ?? '')));
  });
  const value = JSON.parse(rendered);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('請填一個 JSON 物件');
  if (encoder.encode(JSON.stringify(value)).length > REQUEST_LIMIT) throw new Error('送出的 JSON 超過 8 KB');
  return value;
}

export function deliveryStore(db) {
  const statement = row => [`INSERT INTO flow_deliveries
    (id, project, conn_id, conn_name, kind, event, card_seq, card_key, input, state, max_tries, next_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
  [row.id, row.project, row.conn_id, row.conn_name, row.kind, row.event, row.card_seq ?? null, row.card_key ?? null,
    JSON.stringify(row.input), row.max_tries, row.created_at, row.created_at, row.created_at]];
  const queue = async row => { const [sql, args] = statement(row); return db.run(sql, ...args); };

  const record = (meta, out, state) => db.run(`INSERT INTO flow_deliveries
    (id, project, conn_id, conn_name, kind, event, card_seq, card_key, state, tries, created_at, updated_at, target_hash, request, response, status, ms, error, replayable)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET state=excluded.state, tries=excluded.tries, updated_at=excluded.updated_at,
      target_hash=excluded.target_hash, request=excluded.request, response=excluded.response, status=excluded.status,
      ms=excluded.ms, error=excluded.error, replayable=excluded.replayable WHERE flow_deliveries.tries <= excluded.tries`,
  meta.id, meta.project, meta.conn_id ?? null, meta.conn_name ?? null, meta.kind, meta.event, meta.card_seq ?? null,
  meta.card_key ?? null, state, meta.tries, meta.created_at, Date.now(), out.targetHash ?? null,
  out.request ? JSON.stringify(out.request) : null, out.response ?? null, out.status ?? null, out.ms ?? null,
  out.error ?? null, out.replayable ? 1 : 0);

  const claim = (id, now, retryMs) => db.run(`UPDATE flow_deliveries SET state='sending', tries=tries+1, next_at=?, updated_at=?
    WHERE id=? AND state IN ('queued','sending') AND next_at<=? AND tries<max_tries`, now + retryMs, now, id, now);

  function finish(row, out, card, nextAt) {
    return db.run(`UPDATE flow_deliveries SET state=?, next_at=?, card_key=?, input=CASE WHEN CAST(? AS BIGINT) IS NULL THEN NULL ELSE input END,
      updated_at=?, target_hash=?, request=?, response=?, status=?, ms=?, error=?, replayable=?
      WHERE id=? AND state='sending' AND tries=?`,
    nextAt ? 'queued' : out.ok ? 'ok' : 'failed', nextAt, card ?? null, nextAt, Date.now(), out.targetHash ?? null,
    out.request ? JSON.stringify(out.request) : null, out.response ?? null, out.status ?? null, out.ms ?? null,
    out.error ?? null, out.replayable ? 1 : 0, row.id, row.tries);
  }

  const due = (now, count) => db.all('SELECT id FROM flow_deliveries WHERE next_at<=? ORDER BY next_at LIMIT ?', now, count);
  const get = id => db.get('SELECT * FROM flow_deliveries WHERE id=?', id);
  const expire = now => db.run(`DELETE FROM flow_deliveries WHERE id IN
    (SELECT id FROM flow_deliveries WHERE created_at < ? ORDER BY created_at LIMIT 100)`, now - RETENTION_MS);
  return { queue, statement, record, claim, finish, due, get, expire };
}
