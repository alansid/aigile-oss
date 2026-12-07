// Test-only preload: count PostgreSQL pool queries without recording SQL or parameters.
const fs = require('node:fs');
const { Pool } = require('pg');
const query = Pool.prototype.query;
Pool.prototype.query = function (...args) {
  if (process.env.AIGILE_CARD_QUERY_COUNT_FILE) fs.appendFileSync(process.env.AIGILE_CARD_QUERY_COUNT_FILE, '.');
  return query.apply(this, args);
};
