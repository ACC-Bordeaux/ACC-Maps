import Database from 'better-sqlite3';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MIGRATIONS_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../migrations');
/** Base de l'application (parcours…) : peut être versionnée en dev (data-dev/), ne contient rien de sensible. */
export const APP_MIGRATIONS_DIR = resolve(MIGRATIONS_ROOT, 'app');
/** Base d'authentification (comptes, sessions) : jamais versionnée. */
export const AUTH_MIGRATIONS_DIR = resolve(MIGRATIONS_ROOT, 'auth');

export type Db = Database.Database;

export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  return db;
}

/** Applique les fichiers NNNN_*.sql de `dir` non encore appliqués à `db`, chacun dans une transaction. */
export function migrate(db: Db, dir: string): string[] {
  db.exec(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       name TEXT PRIMARY KEY,
       applied_at TEXT NOT NULL DEFAULT (datetime('now'))
     )`,
  );
  const done = new Set(
    db
      .prepare('SELECT name FROM schema_migrations')
      .all()
      .map((r) => (r as { name: string }).name),
  );
  const applied: string[] = [];
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    if (done.has(file)) continue;
    const sql = readFileSync(resolve(dir, file), 'utf8');
    db.transaction(() => {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (name) VALUES (?)').run(file);
    })();
    applied.push(file);
  }
  return applied;
}
