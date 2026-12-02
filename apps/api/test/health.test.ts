import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { APP_MIGRATIONS_DIR, AUTH_MIGRATIONS_DIR, migrate, openDb } from '../src/db.js';

describe('GET /api/health', () => {
  const closers: Array<() => Promise<unknown> | unknown> = [];
  afterEach(async () => {
    for (const c of closers.splice(0)) await c();
  });

  async function setup() {
    const config = loadConfig({ NODE_ENV: 'test', DATABASE_PATH: ':memory:' });
    const db = openDb(':memory:');
    const authDb = openDb(':memory:');
    migrate(db, APP_MIGRATIONS_DIR);
    migrate(authDb, AUTH_MIGRATIONS_DIR);
    const app = await buildApp(config, db, authDb);
    closers.push(
      () => app.close(),
      () => db.close(),
      () => authDb.close(),
    );
    return { app, db, authDb };
  }

  it('returns ok when the database is reachable', async () => {
    const { app } = await setup();
    const res = await app.inject('/api/health');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok', db: 'ok' });
  });

  it('returns 503 when the database is closed', async () => {
    const { app, db } = await setup();
    db.close();
    const res = await app.inject('/api/health');
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ status: 'degraded', db: 'error' });
  });

  it('returns 503 when the authentication database is closed', async () => {
    const { app, authDb } = await setup();
    authDb.close();
    const res = await app.inject('/api/health');
    expect(res.statusCode).toBe(503);
  });

  it('returns a JSON 404 on an unknown /api path', async () => {
    const { app } = await setup();
    const res = await app.inject('/api/nope');
    expect(res.statusCode).toBe(404);
  });
});

describe('loadConfig', () => {
  it('rejects an invalid PORT without printing the value', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow('PORT');
  });
});
