// SQLite 连接与迁移（node:sqlite，零原生 npm 依赖）
// 连接级 PRAGMA 每次必设：WAL、busy_timeout=5000、foreign_keys=ON、synchronous=NORMAL。
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), 'migrations');

export function openDb(dbPath) {
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA synchronous = NORMAL');
  db.exec('PRAGMA journal_mode = WAL');

  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  const applied = new Set(db.prepare('SELECT name FROM schema_migrations').all().map((r) => r.name));
  const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
  const ins = db.prepare('INSERT INTO schema_migrations(name, applied_at) VALUES(?, ?)');
  for (const f of files) {
    if (applied.has(f)) continue;
    const sql = readFileSync(join(MIGRATIONS_DIR, f), 'utf8');
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(sql);
      ins.run(f, new Date().toISOString());
      db.exec('COMMIT');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw new Error(`数据库迁移失败 ${f}: ${e.message}`);
    }
  }

  /** 同步事务包装：禁止在 fn 内 await（node:sqlite 为同步调用，进程内原子）。 */
  function tx(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const res = fn();
      if (res && typeof res.then === 'function') throw new Error('tx(fn) 只支持同步回调');
      db.exec('COMMIT');
      return res;
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw e;
    }
  }

  return { db, tx, close: () => db.close() };
}
