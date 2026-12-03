import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { contentDisposition } from '../src/routes/http/endpoints.js';
import { authed, createTestApp, login } from './helpers.js';

/** Loop of about 20 km: circle of radius 3.2 km around Bordeaux, heading east first, wavy elevation. */
function gpxLoop({ withEle = true, points = 360, closed = true } = {}): string {
  const lat0 = 44.84;
  const lon0 = -0.58;
  const r = 3200;
  const pts: string[] = [];
  for (let i = 0; i <= points; i++) {
    const a = (2 * Math.PI * i) / points;
    // start at the south of the circle, counter-clockwise: the first bearing is east
    const dx = r * Math.sin(a);
    const dy = -r * Math.cos(a);
    const lat = lat0 + dy / 111_320;
    const lon = lon0 + dx / (111_320 * Math.cos((lat0 * Math.PI) / 180));
    const ele = withEle ? `<ele>${(20 + 40 * (1 - Math.cos(a * 3))).toFixed(1)}</ele>` : '';
    if (!closed && i === points) continue;
    pts.push(`<trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}">${ele}</trkpt>`);
  }
  return `<?xml version="1.0"?><gpx version="1.1" creator="test"><trk><name>t</name><trkseg>${pts.join('')}</trkseg></trk></gpx>`;
}

async function multipart(fields: Record<string, string>, file?: { name: string; content: string }) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  if (file) fd.append('file', new Blob([file.content], { type: 'application/gpx+xml' }), file.name);
  const res = new Response(fd);
  return {
    payload: Buffer.from(await res.arrayBuffer()),
    headers: { 'content-type': res.headers.get('content-type')! },
  };
}

describe('route library API', () => {
  const cleanups: Array<() => unknown> = [];
  afterEach(async () => {
    for (const c of cleanups.splice(0)) await c();
  });

  async function setup() {
    const t = await createTestApp();
    cleanups.push(t.close);
    const api = authed(t.app, await login(t.app));
    return { app: t.app, api, dir: t.dir };
  }
  const meta = JSON.stringify({ name: 'Test loop', discipline: 'road', slots: ['wed_long'] });
  const file = (content = gpxLoop()) => ({ name: '08112026_route_20km_80d.gpx', content });

  it('analyse returns stats, track, profile and suggestions without storing anything', async () => {
    const { api, dir } = await setup();
    const res = await api({
      method: 'POST',
      url: '/api/admin/routes/analyse',
      ...(await multipart({}, file())),
    });
    expect(res.statusCode).toBe(200);
    const a = res.json();
    expect(a.distanceM).toBeGreaterThan(19_000);
    expect(a.distanceM).toBeLessThan(21_000);
    expect(a.isLoop).toBe(true);
    expect(a.outboundDirection).toBe('E');
    expect(a.elevationGainM).toBeGreaterThan(100);
    expect(a.profile).toHaveLength(200);
    expect(a.track.length).toBeLessThanOrEqual(400);
    expect(a.suggestions).toEqual({
      name: 'Parcours 001',
      discipline: 'road',
      slots: ['wed_short'],
    });
    expect(readdirSync(dir)).toHaveLength(0);
  });

  it('analyse handles a file without elevation and an open track', async () => {
    const { api } = await setup();
    const res = await api({
      method: 'POST',
      url: '/api/admin/routes/analyse',
      ...(await multipart({}, file(gpxLoop({ withEle: false, points: 36, closed: false })))),
    });
    expect(res.statusCode).toBe(200);
    const a = res.json();
    expect(a.elevationGainM).toBeNull();
    expect(a.relief).toBeNull();
    expect(a.profile).toEqual([]);
    expect(a.isLoop).toBe(false);
  });

  it.each([
    ['not XML', 'this is not a gpx'],
    ['not a GPX', '<html><body/></html>'],
    ['empty track', '<gpx><trk><trkseg/></trk></gpx>'],
  ])('analyse rejects %s (422)', async (_n, content) => {
    const { api } = await setup();
    const res = await api({
      method: 'POST',
      url: '/api/admin/routes/analyse',
      ...(await multipart({}, file(content))),
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().code).toBe('invalid_gpx');
  });

  it('analyse returns 400 without a file', async () => {
    const { api } = await setup();
    const res = await api({
      method: 'POST',
      url: '/api/admin/routes/analyse',
      ...(await multipart({ meta })),
    });
    expect(res.statusCode).toBe(400);
  });

  it('create stores the GPX on disk, then lists and reads the route back', async () => {
    const { api, dir } = await setup();
    const content = gpxLoop();
    const res = await api({
      method: 'POST',
      url: '/api/admin/routes',
      ...(await multipart({ meta }, file(content))),
    });
    expect(res.statusCode).toBe(201);
    const route = res.json();
    expect(route).toMatchObject({
      id: 1,
      name: 'Test loop',
      discipline: 'road',
      slots: ['wed_long'],
      fileName: '08112026_route_20km_80d.gpx',
      isLoop: true,
    });
    expect(route.thumb.length).toBeLessThanOrEqual(60);

    const files = readdirSync(dir);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^[0-9a-f-]{36}\.gpx$/); // never the original name

    const list = (await api('/api/admin/routes')).json();
    expect(list.routes).toHaveLength(1);
    expect(list.routes[0]).not.toHaveProperty('track');
    const one = (await api('/api/admin/routes/1')).json();
    expect(one.track.length).toBeGreaterThan(10);
    expect((await api('/api/admin/routes/99')).statusCode).toBe(404);
    expect((await api('/api/admin/routes/abc')).statusCode).toBe(404);

    // the suggested name for the next one moves on
    const next = await api({
      method: 'POST',
      url: '/api/admin/routes/analyse',
      ...(await multipart({}, file())),
    });
    expect(next.json().suggestions.name).toBe('Parcours 002');
  });

  it('create rejects a duplicate (409) without writing a second file', async () => {
    const { api, dir } = await setup();
    const send = async () =>
      api({
        method: 'POST',
        url: '/api/admin/routes',
        ...(await multipart({ meta }, file())),
      });
    expect((await send()).statusCode).toBe(201);
    const dup = await send();
    expect(dup.statusCode).toBe(409);
    expect(dup.json()).toMatchObject({
      code: 'duplicate',
      existingId: 1,
      existingName: expect.any(String),
    });
    expect(readdirSync(dir)).toHaveLength(1);
  });

  it.each([
    ['without meta', undefined],
    ['empty name', JSON.stringify({ name: ' ', discipline: 'road', slots: [] })],
    ['unknown discipline', JSON.stringify({ name: 'x', discipline: 'bike', slots: [] })],
    ['unknown slot', JSON.stringify({ name: 'x', discipline: 'road', slots: ['night'] })],
    ['old French discipline value', JSON.stringify({ name: 'x', discipline: 'route', slots: [] })],
  ])('create rejects invalid information (%s)', async (_n, m) => {
    const { api, dir } = await setup();
    const res = await api({
      method: 'POST',
      url: '/api/admin/routes',
      ...(await multipart(m ? { meta: m } : {}, file())),
    });
    expect(res.statusCode).toBe(400);
    expect(readdirSync(dir)).toHaveLength(0);
  });

  it('create with an invalid GPX writes nothing to disk', async () => {
    const { api, dir } = await setup();
    const res = await api({
      method: 'POST',
      url: '/api/admin/routes',
      ...(await multipart({ meta }, file('<gpx/>'))),
    });
    expect(res.statusCode).toBe(422);
    expect(readdirSync(dir)).toHaveLength(0);
  });

  it('rejects a file larger than 10 MB (413)', async () => {
    const { api } = await setup();
    const res = await api({
      method: 'POST',
      url: '/api/admin/routes/analyse',
      ...(await multipart({}, file(`<gpx>${' '.repeat(10 * 1024 * 1024 + 10)}</gpx>`))),
    });
    expect(res.statusCode).toBe(413);
  });

  describe('edit, delete and download', () => {
    type Api = Awaited<ReturnType<typeof setup>>['api'];
    async function createOne(api: Api, fileName = file().name) {
      const content = gpxLoop();
      const res = await api({
        method: 'POST',
        url: '/api/admin/routes',
        ...(await multipart({ meta }, { name: fileName, content })),
      });
      expect(res.statusCode).toBe(201);
      return { route: res.json(), content };
    }
    const patch = (api: Api, id: number | string, body: unknown) =>
      api({
        method: 'PATCH',
        url: `/api/admin/routes/${id}`,
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify(body),
      });

    it('PATCH updates name, discipline and slots but not the track or the file', async () => {
      const { api, dir } = await setup();
      const { route } = await createOne(api);
      const filesBefore = readdirSync(dir);
      const res = await patch(api, route.id, {
        name: '  Renamed  ',
        discipline: 'gravel',
        slots: ['sat_short', 'sat_short', 'wed_short'],
      });
      expect(res.statusCode).toBe(200);
      const updated = res.json();
      expect(updated).toMatchObject({
        id: route.id,
        name: 'Renamed',
        discipline: 'gravel',
        slots: ['sat_short', 'wed_short'],
        distanceM: route.distanceM,
        fileName: route.fileName,
      });
      expect(updated.track).toEqual(route.track);
      expect(updated.createdAt).toBe(route.createdAt);
      expect(readdirSync(dir)).toEqual(filesBefore);
      expect((await api(`/api/admin/routes/${route.id}`)).json().name).toBe('Renamed');
    });

    it('PATCH ignores attempts to change computed fields', async () => {
      const { api } = await setup();
      const { route } = await createOne(api);
      const res = await patch(api, route.id, {
        name: 'x',
        discipline: 'road',
        slots: [],
        distanceM: 1,
        track: [[0, 0]],
        fileName: 'evil.gpx',
      });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ distanceM: route.distanceM, fileName: route.fileName });
      expect(res.json().track).toEqual(route.track);
    });

    it.each([
      ['empty name', { name: ' ', discipline: 'road', slots: [] }],
      ['unknown discipline', { name: 'x', discipline: 'bike', slots: [] }],
      ['unknown slot', { name: 'x', discipline: 'road', slots: ['night'] }],
      ['missing fields', { name: 'x' }],
    ])('PATCH rejects invalid information (%s)', async (_n, body) => {
      const { api } = await setup();
      const { route } = await createOne(api);
      expect((await patch(api, route.id, body)).statusCode).toBe(400);
      expect((await api(`/api/admin/routes/${route.id}`)).json().name).toBe('Test loop');
    });

    it('PATCH returns 404 for an unknown or malformed id', async () => {
      const { api } = await setup();
      const body = { name: 'x', discipline: 'road', slots: [] };
      expect((await patch(api, 99, body)).statusCode).toBe(404);
      expect((await patch(api, 'abc', body)).statusCode).toBe(404);
    });

    it('DELETE removes the route and its GPX file (204), then 404', async () => {
      const { api, dir } = await setup();
      const { route } = await createOne(api);
      expect(readdirSync(dir)).toHaveLength(1);
      const del = () => api({ method: 'DELETE', url: `/api/admin/routes/${route.id}` });
      const res = await del();
      expect(res.statusCode).toBe(204);
      expect(res.body).toBe('');
      expect(readdirSync(dir)).toHaveLength(0);
      expect((await api(`/api/admin/routes/${route.id}`)).statusCode).toBe(404);
      expect((await api('/api/admin/routes')).json().routes).toHaveLength(0);
      expect((await del()).statusCode).toBe(404);
      expect((await api({ method: 'DELETE', url: '/api/admin/routes/abc' })).statusCode).toBe(404);
    });

    it('after DELETE the same file can be imported again, and ids are not reused', async () => {
      const { api } = await setup();
      const { route } = await createOne(api);
      await api({ method: 'DELETE', url: `/api/admin/routes/${route.id}` });
      const again = await createOne(api);
      expect(again.route.id).toBe(route.id + 1);
    });

    it('GET /gpx downloads the original bytes as an attachment', async () => {
      const { api } = await setup();
      const { route, content } = await createOne(api, 'V144 Groupe 1 à 5.gpx');
      const res = await api(`/api/admin/routes/${route.id}/gpx`);
      expect(res.statusCode).toBe(200);
      expect(res.rawPayload.equals(Buffer.from(content))).toBe(true);
      expect(res.headers['content-type']).toBe('application/gpx+xml');
      expect(res.headers['content-disposition']).toBe(
        `attachment; filename="V144 Groupe 1 a 5.gpx"; filename*=UTF-8''V144%20Groupe%201%20%C3%A0%205.gpx`,
      );
      expect(res.headers['x-content-type-options']).toBe('nosniff');
    });

    it('GET /gpx returns 404 for an unknown route, and 404 when the file is gone', async () => {
      const { api, dir } = await setup();
      expect((await api('/api/admin/routes/99/gpx')).statusCode).toBe(404);
      const { route } = await createOne(api);
      rmSync(join(dir, readdirSync(dir)[0]!));
      const res = await api(`/api/admin/routes/${route.id}/gpx`);
      expect(res.statusCode).toBe(404);
      expect(res.json().code).toBe('gpx_missing');
    });

    it('a route whose file went missing stays usable, and its file can be put back', async () => {
      const { api, dir } = await setup();
      const content = gpxLoop();
      const { route } = await createOne(api);
      expect((await api(`/api/admin/routes/${route.id}`)).json().gpxMissing).toBe(false);
      const key = readdirSync(dir)[0]!;
      rmSync(join(dir, key));

      // Everything that does not need the file keeps working
      const detail = (await api(`/api/admin/routes/${route.id}`)).json();
      expect(detail.gpxMissing).toBe(true);
      expect(detail.track.length).toBeGreaterThan(0);
      expect((await api('/api/admin/routes')).json().routes).toHaveLength(1);
      expect((await api(`/api/admin/routes/${route.id}/gpx`)).json().code).toBe('gpx_missing');

      // Importing it again is refused as a duplicate: it is restored instead
      const restore = (name: string, body: string) =>
        multipart({}, { name, content: body }).then((m) =>
          api({ method: 'PUT', url: `/api/admin/routes/${route.id}/gpx`, ...m }),
        );
      const wrong = await restore('other.gpx', gpxLoop({ points: 200 }));
      expect(wrong.statusCode).toBe(422);
      expect(wrong.json().code).toBe('gpx_mismatch');
      expect(readdirSync(dir)).toHaveLength(0);

      expect((await restore('again.gpx', content)).statusCode).toBe(204);
      expect(readdirSync(dir)).toEqual([key]); // same key: nothing else changes
      expect((await api(`/api/admin/routes/${route.id}`)).json().gpxMissing).toBe(false);
      expect((await api(`/api/admin/routes/${route.id}/gpx`)).statusCode).toBe(200);

      const again = await restore('again.gpx', content);
      expect(again.statusCode).toBe(409);
      expect(again.json().code).toBe('gpx_present');
      expect(
        (await restore('x.gpx', content).then(() => api('/api/admin/routes/99/gpx'))).statusCode,
      ).toBe(404);
    });
  });
});

describe('contentDisposition', () => {
  it('keeps a plain name and adds the extension when missing', () => {
    expect(contentDisposition('ride.gpx')).toContain('filename="ride.gpx"');
    expect(contentDisposition('ride')).toContain('filename="ride.gpx"');
  });
  it('neutralises quotes, slashes and control characters (no header or path injection)', () => {
    const h = contentDisposition('a"b/c\\d\r\ne.gpx');
    expect(h).not.toMatch(/[\r\n]/);
    expect(h.split('"').length).toBe(3); // only the two delimiting quotes
    expect(h).not.toContain('/');
  });
  it('normalises decomposed Unicode (macOS file names) to composed characters', () => {
    const decomposed = 'V144 Groupe 1 a\u0300 5.gpx';
    expect(contentDisposition(decomposed)).toContain(
      "filename*=UTF-8''V144%20Groupe%201%20%C3%A0%205.gpx",
    );
  });
  it('falls back to a default name when nothing usable is left', () => {
    expect(contentDisposition('   ')).toContain('filename="route.gpx"');
  });
});
