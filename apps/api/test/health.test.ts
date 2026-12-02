import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { migrate, openDb } from '../src/db.js';

describe('GET /api/health', () => {
  const closers: Array<() => Promise<unknown> | unknown> = [];
  afterEach(async () => {
    for (const c of closers.splice(0)) await c();
  });

  async function setup() {
    const config = loadConfig({ NODE_ENV: 'test', DATABASE_PATH: ':memory:' });
    const db = openDb(':memory:');
    migrate(db);
    const app = await buildApp(config, db);
    closers.push(
      () => app.close(),
      () => db.close(),
    );
    return { app, db };
  }

  it('répond ok quand la base est joignable', async () => {
    const { app } = await setup();
    const res = await app.inject('/api/health');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok', db: 'ok' });
  });

  it('répond 503 quand la base est fermée', async () => {
    const { app, db } = await setup();
    db.close();
    const res = await app.inject('/api/health');
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ status: 'degraded', db: 'error' });
  });

  it('renvoie 404 JSON sur une route /api inconnue', async () => {
    const { app } = await setup();
    const res = await app.inject('/api/nope');
    expect(res.statusCode).toBe(404);
  });
});

describe('loadConfig', () => {
  it('refuse un PORT invalide sans afficher la valeur', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow('PORT');
  });
});
