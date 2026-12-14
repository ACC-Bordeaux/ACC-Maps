import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { authed, createTestApp, login } from './helpers.js';

/** Small GPX; `n` changes the track so that each file has its own hash (no duplicate). */
const gpx = (n: number) =>
  `<?xml version="1.0"?><gpx version="1.1" creator="test"><trk><trkseg>${Array.from(
    { length: 40 },
    (_, i) =>
      `<trkpt lat="${(44.84 + i * 0.001 + n * 0.01).toFixed(5)}" lon="-0.58"><ele>${20 + (i % 7)}</ele></trkpt>`,
  ).join('')}</trkseg></trk></gpx>`;

describe('public routes API', () => {
  const cleanups: Array<() => unknown> = [];
  afterEach(async () => {
    for (const c of cleanups.splice(0)) await c();
  });

  /** App with `count` routes created through the admin API; the public API is called without a session. */
  async function setup(count = 3, env: Record<string, string> = {}) {
    const t = await createTestApp('2025-01-01', { env });
    cleanups.push(t.close);
    const admin = authed(t.app, await login(t.app));
    for (let i = 1; i <= count; i++) {
      const fd = new FormData();
      fd.append(
        'meta',
        JSON.stringify({
          name: `Route ${i}`,
          discipline: i % 2 ? 'road' : 'gravel',
          slots: ['wed_long'],
        }),
      );
      fd.append('file', new Blob([gpx(i)]), `secret_${i}.gpx`);
      const res = new Response(fd);
      const created = await admin({
        method: 'POST',
        url: '/api/admin/routes',
        payload: Buffer.from(await res.arrayBuffer()),
        headers: { 'content-type': res.headers.get('content-type')! },
      });
      expect(created.statusCode).toBe(201);
    }
    // Members only: the public API is called with a session (any role)
    return { ...t, app: { inject: admin } as unknown as typeof t.app, anon: t.app };
  }

  it('lists routes with pagination, newest first, without the stored file name', async () => {
    const { app } = await setup(3);
    const res = await app.inject('/api/public/routes?pageSize=2');
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ page: 1, pageSize: 2, total: 3, totalPages: 2 });
    expect(body.routes.map((r: { name: string }) => r.name)).toEqual(['Route 3', 'Route 2']);
    expect(body.routes[0]).not.toHaveProperty('fileName');
    expect(body.routes[0].distanceM).toBeGreaterThan(0);

    const page2 = (await app.inject('/api/public/routes?pageSize=2&page=2')).json();
    expect(page2.routes.map((r: { name: string }) => r.name)).toEqual(['Route 1']);
    const beyond = (await app.inject('/api/public/routes?pageSize=2&page=9')).json();
    expect(beyond.routes).toEqual([]);
    expect(beyond.total).toBe(3);
  });

  it('filters by discipline', async () => {
    const { app } = await setup(3);
    const body = (await app.inject('/api/public/routes?discipline=gravel')).json();
    expect(body.total).toBe(1);
    expect(body.routes[0].name).toBe('Route 2');
  });

  it.each(['page=0', 'pageSize=101', 'pageSize=abc', 'discipline=bmx'])(
    'rejects invalid query %s (400)',
    async (q) => {
      const { app } = await setup(0);
      const res = await app.inject(`/api/public/routes?${q}`);
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe('invalid_query');
    },
  );

  it('returns the detail with the absolute GPX link', async () => {
    const { app } = await setup(1);
    const res = await app.inject('/api/public/routes/1');
    expect(res.statusCode).toBe(200);
    const r = res.json();
    expect(r).toMatchObject({
      id: 1,
      name: 'Route 1',
      gpxUrl: 'http://localhost:3000/api/public/routes/1/gpx',
    });
    expect(r.track.length).toBeGreaterThan(1);
    expect(r).not.toHaveProperty('fileName');
  });

  it.each(['/api/public/routes/999', '/api/public/routes/abc', '/api/public/routes/999/gpx'])(
    'returns 404 for %s',
    async (url) => {
      const { app } = await setup(1);
      expect((await app.inject(url)).statusCode).toBe(404);
    },
  );

  it('gives the GPX link, then downloads the file at that link', async () => {
    const { app } = await setup(1);
    const link = (await app.inject('/api/public/routes/1/gpx-link')).json();
    expect(link).toEqual({ url: 'http://localhost:3000/api/public/routes/1/gpx' });

    const res = await app.inject(new URL(link.url).pathname);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/gpx+xml');
    expect(res.headers['content-disposition']).toContain('parcours-001.gpx');
    expect(res.body).toBe(gpx(1));
  });

  it('reports a missing GPX file: no link in the detail, 404 gpx_missing elsewhere', async () => {
    const { app, dir } = await setup(1);
    const { readdirSync } = await import('node:fs');
    for (const f of readdirSync(dir)) rmSync(join(dir, f));

    expect((await app.inject('/api/public/routes/1')).json().gpxUrl).toBeNull();
    for (const url of ['/api/public/routes/1/gpx-link', '/api/public/routes/1/gpx']) {
      const res = await app.inject(url);
      expect(res.statusCode).toBe(404);
      expect(res.json().code).toBe('gpx_missing');
    }
  });

  it('rate limits per client with 429 and Retry-After', async () => {
    const { app } = await setup(1, { PUBLIC_API_RATE_LIMIT: '3' });
    for (let i = 0; i < 3; i++) {
      expect((await app.inject('/api/public/routes')).statusCode).toBe(200);
    }
    const res = await app.inject('/api/public/routes');
    expect(res.statusCode).toBe(429);
    expect(res.json()).toMatchObject({ code: 'rate_limited' });
    expect(res.headers['retry-after']).toBeDefined();
    // another client is not affected
    const other = await app.inject({ url: '/api/public/routes', remoteAddress: '10.0.0.9' });
    expect(other.statusCode).toBe(200);
  });

  it('applies a stricter limit to GPX downloads', async () => {
    const { app } = await setup(1, { PUBLIC_API_GPX_RATE_LIMIT: '2' });
    for (let i = 0; i < 2; i++) {
      expect((await app.inject('/api/public/routes/1/gpx')).statusCode).toBe(200);
    }
    expect((await app.inject('/api/public/routes/1/gpx')).statusCode).toBe(429);
    expect((await app.inject('/api/public/routes/1')).statusCode).toBe(200);
  });

  it('serves the OpenAPI description, which documents every public endpoint', async () => {
    const { app } = await setup(0);
    const res = await app.inject('/api/public/openapi.yaml');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/yaml');
    expect(res.body).toMatch(/^openapi: 3\.1/);
    for (const path of [
      '/api/public/routes:',
      '/api/public/routes/{id}:',
      '/api/public/routes/{id}/gpx-link:',
      '/api/public/routes/{id}/gpx:',
    ]) {
      expect(res.body).toContain(`  ${path}`);
    }
  });

  it('requires a session, but keeps the API description readable without one', async () => {
    const { anon } = await setup(1);
    for (const url of ['/api/public/routes', '/api/public/routes/1', '/api/public/routes/1/gpx']) {
      const res = await anon.inject(url);
      expect(res.statusCode).toBe(401);
      expect(res.json().code).toBe('unauthenticated');
    }
    expect((await anon.inject('/api/public/openapi.yaml')).statusCode).toBe(200);
  });

  it('does not open the admin API', async () => {
    const { anon } = await setup(1);
    expect((await anon.inject('/api/admin/routes')).statusCode).toBe(401);
  });
});
