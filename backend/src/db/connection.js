import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

/**
 * Create and configure a SQLite connection via better-sqlite3.
 * Supports ":memory:" for isolated automated testing.
 */
export function createDatabase(dbPath) {
  if (dbPath !== ':memory:') {
    const resolved = path.resolve(dbPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    const db = new Database(resolved);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    db.pragma('busy_timeout = 5000');
    return db;
  }

  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  return db;
}
