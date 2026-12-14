import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { buildApp } from '../src/app.js';
import type { SlackGateway } from '../src/slack/application/ports.js';
import { createAuth } from '../src/auth/auth.js';
import { loadConfig, type Config } from '../src/config.js';
import { APP_MIGRATIONS_DIR, AUTH_MIGRATIONS_DIR, migrate, openDb, type Db } from '../src/db.js';

export const TEST_USER = {
  email: 'mapper@acc.test',
  name: 'Mapper Test',
  password: 'motdepasse-solide-1',
};
/** A member (what a Slack sign-in creates): no admin access. Created with a password only for the tests. */
export const TEST_MEMBER = {
  email: 'member@acc.test',
  name: 'Member Test',
  password: 'motdepasse-solide-2',
};
export const ORIGIN = 'http://localhost:3000';

/** Full app (two in-memory SQLite databases, GPX in a temporary folder) and its cleanup function. */
/** `today` is fixed so that tests do not depend on the real date (group rides before it are read-only). */
export async function createTestApp(
  today = '2025-01-01',
  opts: { slack?: SlackGateway; privateOnly?: boolean; env?: Record<string, string> } = {},
): Promise<{
  app: FastifyInstance;
  dir: string;
  close: () => Promise<void>;
  db: Db;
  config: Config;
}> {
  const dir = mkdtempSync(join(tmpdir(), 'accmaps-gpx-'));
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_PATH: ':memory:',
    GPX_DIR: dir,
    // Public channels allowed unless a test asks for the restricted (non production) behaviour
    SLACK_ALLOW_PUBLIC_CHANNELS: opts.privateOnly ? 'false' : 'true',
    ...opts.env,
  });
  const db: Db = openDb(':memory:');
  const authDb = openDb(':memory:');
  migrate(db, APP_MIGRATIONS_DIR);
  migrate(authDb, AUTH_MIGRATIONS_DIR);
  const app = await buildApp(config, db, authDb, {
    today: () => today,
    now: () => new Date(`${today}T09:00:00Z`),
    slack: opts.slack,
  });

  // A mapper account (public sign-up is disabled: go through the "admin" auth instance)
  await createAuth(config, authDb, { allowSignUp: true, role: 'mapper' }).api.signUpEmail({
    body: TEST_USER,
  });

  await createAuth(config, authDb, { allowSignUp: true }).api.signUpEmail({ body: TEST_MEMBER });

  const close = async () => {
    await app.close();
    db.close();
    authDb.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { app, dir, close, db, config };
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
