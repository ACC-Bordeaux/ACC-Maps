import { afterEach, describe, expect, it } from 'vitest';
import { authed, createTestApp, login, ORIGIN, TEST_USER } from './helpers.js';

describe('authentication', () => {
  const cleanups: Array<() => unknown> = [];
  afterEach(async () => {
    for (const c of cleanups.splice(0)) await c();
  });
  async function setup() {
    const t = await createTestApp();
    cleanups.push(t.close);
    return t.app;
  }

  const routes = [
    ['GET', '/api/admin/routes'],
    ['GET', '/api/admin/routes/1'],
    ['POST', '/api/admin/routes'],
    ['POST', '/api/admin/routes/analyse'],
    ['PATCH', '/api/admin/routes/1'],
    ['DELETE', '/api/admin/routes/1'],
    ['GET', '/api/admin/routes/1/gpx'],
  ] as const;

  it.each(routes)('%s %s returns 401 without a session', async (method, url) => {
    const app = await setup();
    const res = await app.inject({ method, url });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ code: 'unauthenticated' });
  });

  it('rejects an invalid session cookie', async () => {
    const app = await setup();
    const res = await app.inject({
      url: '/api/admin/routes',
      headers: { cookie: 'better-auth.session_token=forge.signature' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('allows access after sign-in', async () => {
    const app = await setup();
    const api = authed(app, await login(app));
    const res = await api('/api/admin/routes');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ routes: [] });
  });

  it('rejects a wrong password', async () => {
    const app = await setup();
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/email',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      payload: { email: TEST_USER.email, password: 'pas-le-bon-mot-de-passe' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('does not open public sign-up', async () => {
    const app = await setup();
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      payload: { email: 'intrus@x.test', name: 'Intrus', password: 'motdepasse-solide-2' },
    });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    // and the account was not created: signing in is impossible
    await expect(
      login(app, { email: 'intrus@x.test', name: 'Intrus', password: 'motdepasse-solide-2' }),
    ).rejects.toThrow();
  });

  it('rejects a write from an unknown origin (403)', async () => {
    const app = await setup();
    const { cookie } = await login(app);
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/routes/analyse',
      headers: { cookie, origin: 'https://evil.example' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('sign-out invalidates the session', async () => {
    const app = await setup();
    const headers = await login(app);
    const out = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-out',
      headers: { ...headers, 'content-type': 'application/json' },
      payload: {},
    });
    expect(out.statusCode).toBe(200);
    const res = await app.inject({ url: '/api/admin/routes', headers });
    expect(res.statusCode).toBe(401);
  });

  it('/api/health stays public', async () => {
    const app = await setup();
    expect((await app.inject('/api/health')).statusCode).toBe(200);
  });
});
