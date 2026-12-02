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
 * Invariant de sécurité : la base de l'application peut être versionnée (data-dev/), la base d'authentification
 * ne l'est jamais. Aucune donnée de compte ne doit donc exister dans la première.
 */
describe('séparation des bases', () => {
  it('la base de l’app ne contient aucune table de compte ni de session', () => {
    const db = openDb(':memory:');
    migrate(db, APP_MIGRATIONS_DIR);
    expect(tables(db)).toEqual(expect.arrayContaining(['parcours', 'schema_migrations']));
    for (const t of ['user', 'account', 'session', 'verification']) {
      expect(tables(db)).not.toContain(t);
    }
    db.close();
  });

  it('la base d’authentification ne contient pas les parcours', () => {
    const db = openDb(':memory:');
    migrate(db, AUTH_MIGRATIONS_DIR);
    expect(tables(db)).toEqual(
      expect.arrayContaining(['user', 'account', 'session', 'verification']),
    );
    expect(tables(db)).not.toContain('parcours');
    db.close();
  });

  it('les migrations s’appliquent une seule fois par base', () => {
    const db = openDb(':memory:');
    expect(migrate(db, AUTH_MIGRATIONS_DIR)).toEqual(['0001_auth.sql']);
    expect(migrate(db, AUTH_MIGRATIONS_DIR)).toEqual([]);
    db.close();
  });

  describe('chemin de la base d’authentification', () => {
    it('par défaut : auth.db à côté de la base de l’app', () => {
      expect(loadConfig({ DATABASE_PATH: '/data/accmaps.db' }).AUTH_DATABASE_PATH).toBe(
        '/data/auth.db',
      );
      expect(loadConfig({ DATABASE_PATH: ':memory:' }).AUTH_DATABASE_PATH).toBe(':memory:');
    });
    it('surchargeable (dossier non versionné en dev)', () => {
      expect(
        loadConfig({ DATABASE_PATH: '/data/accmaps.db', AUTH_DATABASE_PATH: '/auth/auth.db' })
          .AUTH_DATABASE_PATH,
      ).toBe('/auth/auth.db');
    });
  });
});
