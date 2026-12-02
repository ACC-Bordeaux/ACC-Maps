import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { ensureDevUser, ensureSuperAdmin } from '../src/auth/bootstrap.js';
import { loadConfig } from '../src/config.js';
import { migrate, openDb } from '../src/db.js';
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
    const db = openDb(':memory:');
    migrate(db);
    cleanups.push(() => db.close());
    return { config, db };
  }
  const users = (db: ReturnType<typeof setup>['db']) =>
    db.prepare('select email, name, role from "user"').all() as Array<{
      email: string;
      name: string;
      role: string;
    }>;

  it('crée le compte avec le rôle superadmin', async () => {
    const { config, db } = setup();
    expect(await ensureSuperAdmin(config, db)).toBe('created');
    expect(users(db)).toEqual([
      { email: 'super@acc.test', name: 'Super admin', role: 'superadmin' },
    ]);
  });

  it('est idempotent et ne touche pas un compte existant', async () => {
    const { config, db } = setup();
    await ensureSuperAdmin(config, db);
    const hash = () => db.prepare('select password from account').get();
    const before = hash();
    // même e-mail, autre mot de passe et autre nom dans l'environnement : rien ne change
    const changed = loadConfig({
      NODE_ENV: 'test',
      SUPERADMIN_EMAIL: SA.email,
      SUPERADMIN_PASSWORD: 'a'.repeat(14),
      SUPERADMIN_NAME: 'Autre nom',
    });
    expect(await ensureSuperAdmin(changed, db)).toBe('exists');
    expect(users(db)).toHaveLength(1);
    expect(users(db)[0]!.name).toBe('Super admin');
    expect(hash()).toEqual(before);
  });

  it('ne promeut pas un compte ordinaire qui porte déjà cet e-mail', async () => {
    const { config, db } = setup();
    db.prepare(
      `insert into "user" (id, name, email, emailVerified, createdAt, updatedAt) values ('u1','Ordinaire','super@acc.test',0,'2026-01-01','2026-01-01')`,
    ).run();
    expect(await ensureSuperAdmin(config, db)).toBe('exists');
    expect(users(db)[0]!.role).toBe('mappeur');
  });

  it('ne fait rien sans variables', async () => {
    const { db } = setup();
    const none = loadConfig({ NODE_ENV: 'test', SUPERADMIN_EMAIL: '', SUPERADMIN_PASSWORD: '' });
    expect(await ensureSuperAdmin(none, db)).toBe('disabled');
    expect(users(db)).toEqual([]);
  });

  it('le super admin peut se connecter et accéder à l’admin', async () => {
    const { config, db } = setup();
    await ensureSuperAdmin(config, db);
    const app = await buildApp(config, db);
    cleanups.push(() => app.close());
    const api = authed(app, await login(app, { ...SA, name: 'x' }));
    expect((await api('/api/admin/parcours')).statusCode).toBe(200);
  });

  it('un compte créé par la CLI reste « mappeur »', async () => {
    const { config, db } = setup();
    const { createAuth } = await import('../src/auth/auth.js');
    await createAuth(config, db, { allowSignUp: true }).api.signUpEmail({
      body: { email: 'm@acc.test', name: 'M', password: 'motdepasse-solide-1' },
    });
    expect(users(db)[0]!.role).toBe('mappeur');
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

describe('compte de développement local', () => {
  const DEV = { DEV_USER_EMAIL: 'dev@accmaps.test', DEV_USER_PASSWORD: 'dev-accmaps-2026' };
  const open = () => {
    const db = openDb(':memory:');
    migrate(db);
    return db;
  };

  it('est créé avec le rôle mappeur, sans doublon au second démarrage', async () => {
    const config = loadConfig({ NODE_ENV: 'test', ...DEV });
    const db = open();
    expect(await ensureDevUser(config, db)).toBe('created');
    expect(await ensureDevUser(config, db)).toBe('exists');
    expect(db.prepare('select email, role from "user"').all()).toEqual([
      { email: 'dev@accmaps.test', role: 'mappeur' },
    ]);
    db.close();
  });

  it('peut se connecter', async () => {
    const config = loadConfig({ NODE_ENV: 'test', ...DEV });
    const db = open();
    await ensureDevUser(config, db);
    const app = await buildApp(config, db);
    const headers = await login(app, {
      email: 'dev@accmaps.test',
      name: 'Dev',
      password: DEV.DEV_USER_PASSWORD,
    });
    expect((await authed(app, headers)('/api/admin/parcours')).statusCode).toBe(200);
    await app.close();
    db.close();
  });

  it('ne fait rien sans variables', async () => {
    const db = open();
    expect(await ensureDevUser(loadConfig({ NODE_ENV: 'test' }), db)).toBe('disabled');
    db.close();
  });

  describe('garde-fou : jamais sur un environnement déployé', () => {
    it('accepté en local (URL par défaut, localhost, 127.0.0.1)', () => {
      expect(() => loadConfig({ ...DEV })).not.toThrow();
      expect(() => loadConfig({ ...DEV, BETTER_AUTH_URL: 'http://localhost:3000' })).not.toThrow();
      expect(() => loadConfig({ ...DEV, BETTER_AUTH_URL: 'http://127.0.0.1:3000' })).not.toThrow();
    });
    it.each([
      ['DEV chaussette', 'https://accmaps.sassounet.ovh'],
      ['une IP du réseau', 'http://192.168.1.20:3010'],
      ['un nom qui commence par localhost', 'https://localhost.evil.example'],
    ])('refusé sur %s', (_n, url) => {
      expect(() =>
        loadConfig({
          NODE_ENV: 'production',
          BETTER_AUTH_SECRET: 'x'.repeat(40),
          BETTER_AUTH_URL: url,
          ...DEV,
        }),
      ).toThrow('DEV_USER_EMAIL (réservé au développement local');
    });
    it('refusé en production, sans afficher le mot de passe', () => {
      const attempt = () =>
        loadConfig({ NODE_ENV: 'production', BETTER_AUTH_URL: 'https://x.test', ...DEV });
      expect(attempt).toThrow('DEV_USER_EMAIL');
      expect(attempt).not.toThrow(/dev-accmaps-2026/);
    });
    it('e-mail sans mot de passe, et inversement : refusé', () => {
      expect(() => loadConfig({ DEV_USER_EMAIL: 'dev@accmaps.test' })).toThrow('DEV_USER_PASSWORD');
      expect(() => loadConfig({ DEV_USER_PASSWORD: DEV.DEV_USER_PASSWORD })).toThrow(
        'DEV_USER_EMAIL',
      );
    });
  });
});
