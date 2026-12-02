import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { APP_MIGRATIONS_DIR, AUTH_MIGRATIONS_DIR, migrate, openDb } from '../src/db.js';

const tables = (db: ReturnType<typeof openDb>) =>
  (
    db
      .prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%'")
      .all() as Array<{ name: string }>
  ).map((t) => t.name);

/**
 * Security invariant: the application database may be versioned (data-dev/), the authentication database
 * never is. No account data may therefore exist in the former.
 */
describe('database separation', () => {
  it('the app database has no account or session table', () => {
    const db = openDb(':memory:');
    migrate(db, APP_MIGRATIONS_DIR);
    expect(tables(db)).toEqual(expect.arrayContaining(['routes', 'schema_migrations']));
    for (const t of ['user', 'account', 'session', 'verification']) {
      expect(tables(db)).not.toContain(t);
    }
    db.close();
  });

  it('the authentication database has no route table', () => {
    const db = openDb(':memory:');
    migrate(db, AUTH_MIGRATIONS_DIR);
    expect(tables(db)).toEqual(
      expect.arrayContaining(['user', 'account', 'session', 'verification']),
    );
    expect(tables(db)).not.toContain('routes');
    db.close();
  });

  it('migrations apply only once per database', () => {
    const db = openDb(':memory:');
    expect(migrate(db, AUTH_MIGRATIONS_DIR)).toEqual(['0001_auth.sql']);
    expect(migrate(db, AUTH_MIGRATIONS_DIR)).toEqual([]);
    db.close();
  });

  describe('authentication database path', () => {
    it('defaults to auth.db next to the app database', () => {
      expect(loadConfig({ DATABASE_PATH: '/data/accmaps.db' }).AUTH_DATABASE_PATH).toBe(
        '/data/auth.db',
      );
      expect(loadConfig({ DATABASE_PATH: ':memory:' }).AUTH_DATABASE_PATH).toBe(':memory:');
    });
    it('can be overridden (non-versioned folder in dev)', () => {
      expect(
        loadConfig({ DATABASE_PATH: '/data/accmaps.db', AUTH_DATABASE_PATH: '/auth/auth.db' })
          .AUTH_DATABASE_PATH,
      ).toBe('/auth/auth.db');
    });
  });
});
