import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { ensureSuperAdmin } from '../src/auth/bootstrap.js';
import { loadConfig } from '../src/config.js';
import { APP_MIGRATIONS_DIR, AUTH_MIGRATIONS_DIR, migrate, openDb } from '../src/db.js';
import { authed, login } from './helpers.js';

const SA = { email: 'Super@Acc.test', password: 'super-motdepasse-12' };

describe('super admin au démarrage', () => {
  const cleanups: Array<() => unknown> = [];
  afterEach(async () => {
    for (const c of cleanups.splice(0)) await c();
  });

  function setup(env: Record<string, string> = {}) {
    const config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_PATH: ':memory:',
      SUPERADMIN_EMAIL: SA.email,
      SUPERADMIN_PASSWORD: SA.password,
      ...env,
    });
    const authDb = openDb(':memory:');
    migrate(authDb, AUTH_MIGRATIONS_DIR);
    cleanups.push(() => authDb.close());
    return { config, authDb };
  }
  const users = (db: ReturnType<typeof setup>['authDb']) =>
    db.prepare('select email, name, role from "user"').all() as Array<{
      email: string;
      name: string;
      role: string;
    }>;

  it('crée le compte avec le rôle superadmin', async () => {
    const { config, authDb } = setup();
    expect(await ensureSuperAdmin(config, authDb)).toBe('created');
    expect(users(authDb)).toEqual([
      { email: 'super@acc.test', name: 'Super admin', role: 'superadmin' },
    ]);
  });

  it('est idempotent et ne touche pas un compte existant', async () => {
    const { config, authDb } = setup();
    await ensureSuperAdmin(config, authDb);
    const hash = () => authDb.prepare('select password from account').get();
    const before = hash();
    // même e-mail, autre mot de passe et autre nom dans l'environnement : rien ne change
    const changed = loadConfig({
      NODE_ENV: 'test',
      SUPERADMIN_EMAIL: SA.email,
      SUPERADMIN_PASSWORD: 'a'.repeat(14),
      SUPERADMIN_NAME: 'Autre nom',
    });
    expect(await ensureSuperAdmin(changed, authDb)).toBe('exists');
    expect(users(authDb)).toHaveLength(1);
    expect(users(authDb)[0]!.name).toBe('Super admin');
    expect(hash()).toEqual(before);
  });

  it('ne promeut pas un compte ordinaire qui porte déjà cet e-mail', async () => {
    const { config, authDb } = setup();
    authDb
      .prepare(
        `insert into "user" (id, name, email, emailVerified, createdAt, updatedAt) values ('u1','Ordinaire','super@acc.test',0,'2026-01-01','2026-01-01')`,
      )
      .run();
    expect(await ensureSuperAdmin(config, authDb)).toBe('exists');
    expect(users(authDb)[0]!.role).toBe('mappeur');
  });

  it('ne fait rien sans variables', async () => {
    const { authDb } = setup();
    const none = loadConfig({ NODE_ENV: 'test', SUPERADMIN_EMAIL: '', SUPERADMIN_PASSWORD: '' });
    expect(await ensureSuperAdmin(none, authDb)).toBe('disabled');
    expect(users(authDb)).toEqual([]);
  });

  it('le super admin peut se connecter et accéder à l’admin', async () => {
    const { config, authDb } = setup();
    await ensureSuperAdmin(config, authDb);
    const db = openDb(':memory:');
    migrate(db, APP_MIGRATIONS_DIR);
    cleanups.push(() => db.close());
    const app = await buildApp(config, db, authDb);
    cleanups.push(() => app.close());
    const api = authed(app, await login(app, { ...SA, name: 'x' }));
    expect((await api('/api/admin/parcours')).statusCode).toBe(200);
  });

  it('un compte créé par la CLI reste « mappeur »', async () => {
    const { config, authDb } = setup();
    const { createAuth } = await import('../src/auth/auth.js');
    await createAuth(config, authDb, { allowSignUp: true }).api.signUpEmail({
      body: { email: 'm@acc.test', name: 'M', password: 'motdepasse-solide-1' },
    });
    expect(users(authDb)[0]!.role).toBe('mappeur');
  });

  describe('configuration', () => {
    it('refuse un e-mail sans mot de passe, et inversement', () => {
      expect(() => loadConfig({ SUPERADMIN_EMAIL: SA.email })).toThrow('SUPERADMIN_PASSWORD');
      expect(() => loadConfig({ SUPERADMIN_PASSWORD: SA.password })).toThrow('SUPERADMIN_EMAIL');
    });
    it('refuse un mot de passe trop court sans l’afficher', () => {
      const attempt = () =>
        loadConfig({ SUPERADMIN_EMAIL: SA.email, SUPERADMIN_PASSWORD: 'court' });
      expect(attempt).toThrow('SUPERADMIN_PASSWORD (au moins 12 caractères)');
      expect(attempt).not.toThrow(/court/);
    });
    it('traite les variables vides comme absentes (compose)', () => {
      const c = loadConfig({
        SUPERADMIN_EMAIL: '',
        SUPERADMIN_PASSWORD: '',
        BETTER_AUTH_SECRET: '',
      });
      expect(c.SUPERADMIN_EMAIL).toBeUndefined();
      expect(c.BETTER_AUTH_SECRET).toContain('dev-only');
    });
    it('en production, un secret vide reste refusé', () => {
      expect(() =>
        loadConfig({
          NODE_ENV: 'production',
          BETTER_AUTH_SECRET: '',
          BETTER_AUTH_URL: 'https://x.test',
        }),
      ).toThrow('BETTER_AUTH_SECRET');
    });
  });
});
