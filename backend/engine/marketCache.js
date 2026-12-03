const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const databasePath = path.resolve(
  process.env.MARKET_CACHE_DB_PATH || path.join(__dirname, '../data/market-cache.sqlite')
);
let database;

function getDatabase() {
  if (database) return database;

  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  database = new Database(databasePath);
  database.pragma('journal_mode = WAL');
  database.exec(`
    CREATE TABLE IF NOT EXISTS market_cache (
      symbol TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      params TEXT NOT NULL,
      fetched_at INTEGER NOT NULL,
      payload TEXT NOT NULL,
      PRIMARY KEY (symbol, endpoint, params, fetched_at)
    );
    CREATE INDEX IF NOT EXISTS market_cache_lookup
      ON market_cache (symbol, endpoint, params, fetched_at DESC);
  `);
  return database;
}

function serializeParams(params) {
  if (params === undefined || params === null) return '{}';
  return JSON.stringify(params);
}

function getCachedValue(symbol, endpoint, params, ttlMs, now = Date.now()) {
  const row = getDatabase().prepare(`
    SELECT fetched_at, payload
    FROM market_cache
    WHERE symbol = ? AND endpoint = ? AND params = ?
    ORDER BY fetched_at DESC
    LIMIT 1
  `).get(symbol, endpoint, serializeParams(params));

  if (!row || now - row.fetched_at > ttlMs) return null;
  return { value: JSON.parse(row.payload), fetchedAt: row.fetched_at };
}

function setCachedValue(symbol, endpoint, params, value, fetchedAt = Date.now()) {
  getDatabase().prepare(`
    INSERT OR REPLACE INTO market_cache (symbol, endpoint, params, fetched_at, payload)
    VALUES (?, ?, ?, ?, ?)
  `).run(symbol, endpoint, serializeParams(params), fetchedAt, JSON.stringify(value));
}

function closeDatabase() {
  if (!database) return;
  database.close();
  database = undefined;
}

module.exports = { getCachedValue, setCachedValue, closeDatabase };
