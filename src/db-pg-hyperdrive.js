// Worker 用的 Postgres：經 Hyperdrive 連線。Workers 的連線不能跨請求共用，所以每個請求（含排程）開自己的小連線池，
// 用 AsyncLocalStorage 帶給 db；Hyperdrive 在後面保留對資料庫的連線。資料表由部署前的 scripts/migrate-pg.js 建立，這裡不做升級。
import pg from 'pg';
import { AsyncLocalStorage } from 'node:async_hooks';
import { typesFor, pgAdapter } from './db-pg-core.js';

const requests = new AsyncLocalStorage();
const types = typesFor(pg);

export function withPg(env, fn) {
  // 一個請求最多同時 6 條對外連線，留一條給 fetch
  const pool = new pg.Pool({ connectionString: env.HYPERDRIVE.connectionString, max: 5, types });
  pool.on('error', e => console.error('Postgres 連線中斷：' + e.message));
  return requests.run(pool, fn); // 請求裡開的非同步工作（含 waitUntil）都拿得到同一個池；請求結束時執行環境會收掉連線
}

const current = () => {
  const pool = requests.getStore();
  if (!pool) throw new Error('Postgres：只能在請求或排程裡查資料庫');
  return pool;
};
export const hyperdriveDb = () => pgAdapter({ query: (...a) => current().query(...a), connect: () => current().connect(), end: async () => {} });
