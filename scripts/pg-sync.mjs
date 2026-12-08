// 測試用：在子程序跑一句 SQL（Postgres），讓 browser-kit 的 get／sql 在 Postgres 模式也能同步呼叫。
// 只給 scripts/browser-kit.js 用：stdin 收 JSON { dir, op: 'get'|'all'|'run', sql, args }，stdout 印結果的 JSON。
// 連線只用 AIGILE_TEST_PG_URL（assertTestPgUrl 檢查只准本機），schema 由 startServer 先建好，這裡只連單一 Client 免每次重跑 migratePg 與開 Pool。
import pg from 'pg';
import { assertTestPgUrl, testSchemaFor } from '../src/db-pg.js';
import { queryToPg } from '../src/sql-pg.js';

const types = {
  getTypeParser(oid, format) {
    if (oid === 20 || oid === 1700) return v => (v === null ? null : Number(v));
    if (oid === 16) return v => (v === 't' ? 1 : 0);
    const base = pg.types.getTypeParser(oid, format);
    if (oid === 17) return v => { const b = base(v); return new Uint8Array(b.buffer, b.byteOffset, b.byteLength); };
    return base;
  },
};

let input = '';
for await (const chunk of process.stdin) input += chunk;
const { dir, op, sql, args } = JSON.parse(input);
const schema = testSchemaFor(dir);
const c = new pg.Client({
  connectionString: assertTestPgUrl(process.env.AIGILE_TEST_PG_URL || ''),
  types,
  options: `-c search_path="${schema}"`,
});
await c.connect();
try {
  const t = queryToPg(sql);
  const values = args.map((v, i) => {
    if (t.arrays.includes(i)) return typeof v === 'string' ? JSON.parse(v) : v;
    if (typeof v === 'number' && !Number.isInteger(v) && Number.isFinite(v)) return Math.round(v);
    return v === undefined ? null : v;
  });
  const r = await c.query(t.text, values);
  let out;
  if (op === 'get' || op === 'all') {
    for (const row of r.rows) delete row.rowid;
    out = op === 'all' ? r.rows : r.rows[0] ?? null;
  } else {
    out = { changes: r.rowCount ?? 0 };
  }
  process.stdout.write(JSON.stringify(out));
} finally { await c.end(); }
