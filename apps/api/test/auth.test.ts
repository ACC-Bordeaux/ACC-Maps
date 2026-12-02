import { afterEach, describe, expect, it } from 'vitest';
import { authed, createTestApp, login, ORIGIN, TEST_USER } from './helpers.js';

describe('authentification', () => {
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
    ['GET', '/api/admin/parcours'],
    ['GET', '/api/admin/parcours/1'],
    ['POST', '/api/admin/parcours'],
    ['POST', '/api/admin/parcours/analyse'],
  ] as const;

  it.each(routes)('%s %s renvoie 401 sans session', async (method, url) => {
    const app = await setup();
    const res = await app.inject({ method, url });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ code: 'unauthenticated' });
  });

  it('refuse un cookie de session invalide', async () => {
    const app = await setup();
    const res = await app.inject({
      url: '/api/admin/parcours',
      headers: { cookie: 'better-auth.session_token=forge.signature' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('autorise l’accès après connexion', async () => {
    const app = await setup();
    const api = authed(app, await login(app));
    const res = await api('/api/admin/parcours');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ parcours: [] });
  });

  it('refuse une mauvaise connexion', async () => {
    const app = await setup();
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/email',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      payload: { email: TEST_USER.email, password: 'pas-le-bon-mot-de-passe' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('n’ouvre pas l’inscription publique', async () => {
    const app = await setup();
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      payload: { email: 'intrus@x.test', name: 'Intrus', password: 'motdepasse-solide-2' },
    });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    // et le compte n'a pas été créé : connexion impossible
    await expect(
      login(app, { email: 'intrus@x.test', name: 'Intrus', password: 'motdepasse-solide-2' }),
    ).rejects.toThrow();
  });

  it('refuse une écriture venant d’une origine inconnue (403)', async () => {
    const app = await setup();
    const { cookie } = await login(app);
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/parcours/analyse',
      headers: { cookie, origin: 'https://evil.example' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('la déconnexion invalide la session', async () => {
    const app = await setup();
    const headers = await login(app);
    const out = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-out',
      headers: { ...headers, 'content-type': 'application/json' },
      payload: {},
    });
    expect(out.statusCode).toBe(200);
    const res = await app.inject({ url: '/api/admin/parcours', headers });
    expect(res.statusCode).toBe(401);
  });

  it('/api/health reste public', async () => {
    const app = await setup();
    expect((await app.inject('/api/health')).statusCode).toBe(200);
  });
});
