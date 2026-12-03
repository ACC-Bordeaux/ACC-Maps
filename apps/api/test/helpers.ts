import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { InjectOptions } from 'fastify';
import { buildApp } from '../src/app.js';
import { createAuth } from '../src/auth/auth.js';
import { loadConfig } from '../src/config.js';
import { APP_MIGRATIONS_DIR, AUTH_MIGRATIONS_DIR, migrate, openDb } from '../src/db.js';

export const TEST_USER = {
  email: 'mapper@acc.test',
  name: 'Mapper Test',
  password: 'motdepasse-solide-1',
};
export const ORIGIN = 'http://localhost:3000';

/** Full app (two in-memory SQLite databases, GPX in a temporary folder) and its cleanup function. */
/** `today` is fixed so that tests do not depend on the real date (group rides before it are read-only). */
export async function createTestApp(today = '2025-01-01') {
  const dir = mkdtempSync(join(tmpdir(), 'accmaps-gpx-'));
  const config = loadConfig({ NODE_ENV: 'test', DATABASE_PATH: ':memory:', GPX_DIR: dir });
  const db = openDb(':memory:');
  const authDb = openDb(':memory:');
  migrate(db, APP_MIGRATIONS_DIR);
  migrate(authDb, AUTH_MIGRATIONS_DIR);
  const app = await buildApp(config, db, authDb, { today: () => today });

  // A mapper account (public sign-up is disabled: go through the "admin" auth instance)
  await createAuth(config, authDb, { allowSignUp: true }).api.signUpEmail({ body: TEST_USER });

  const close = async () => {
    await app.close();
    db.close();
    authDb.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { app, dir, close };
}

type App = Awaited<ReturnType<typeof createTestApp>>['app'];

/** Signs in and returns the headers (session cookie + origin) to attach to requests. */
export async function login(app: App, creds = TEST_USER) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-in/email',
    headers: { origin: ORIGIN, 'content-type': 'application/json' },
    payload: { email: creds.email, password: creds.password },
  });
  if (res.statusCode !== 200) throw new Error(`sign-in failed: ${res.statusCode} ${res.body}`);
  const cookie = [res.headers['set-cookie']]
    .flat()
    .filter((c): c is string => !!c)
    .map((c) => c.split(';')[0])
    .join('; ');
  return { cookie, origin: ORIGIN };
}

/** `inject` that automatically attaches the session. */
export function authed(app: App, headers: Record<string, string>) {
  return (opts: string | InjectOptions) => {
    const o = typeof opts === 'string' ? { url: opts } : opts;
    return app.inject({ ...o, headers: { ...headers, ...(o.headers as Record<string, string>) } });
  };
}
