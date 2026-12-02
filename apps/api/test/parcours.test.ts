import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { migrate, openDb } from '../src/db.js';
import {
  bearingDeg,
  classifyRelief,
  elevationGain,
  guessPratique,
  simplify,
  suggestCreneaux,
  toDirection,
} from '../src/parcours/domain/gpx.js';

/** Boucle d'environ 20 km : cercle de rayon 3,2 km autour de Bordeaux, départ vers l'est, altitude en vague. */
function gpxLoop({ withEle = true, points = 360, closed = true } = {}): string {
  const lat0 = 44.84;
  const lon0 = -0.58;
  const r = 3200;
  const pts: string[] = [];
  for (let i = 0; i <= points; i++) {
    const a = (2 * Math.PI * i) / points;
    // départ au sud du cercle, sens antihoraire : le premier cap est vers l'est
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

describe('calculs GPX', () => {
  it('hystérésis : ignore le bruit sous 3 m', () => {
    expect(elevationGain([10, 11, 10, 12, 10, 11])).toBe(0);
    expect(elevationGain([10, 20, 15, 30])).toBe(25);
  });
  it('relief selon le D+/km', () => {
    expect(classifyRelief(47_000, 222)).toBe('plat');
    expect(classifyRelief(81_500, 813)).toBe('vallonne');
    expect(classifyRelief(50_000, 1500)).toBe('montagneux');
  });
  it('créneaux suggérés selon la distance', () => {
    expect(suggestCreneaux(47_000)).toEqual(['mer_courte']);
    expect(suggestCreneaux(81_500)).toEqual(['we_courte']);
    expect(suggestCreneaux(159_000)).toEqual([]);
  });
  it('pratique devinée depuis le nom de fichier', () => {
    expect(guessPratique('08112026_gravel_47km_222d.gpx')).toBe('gravel');
    expect(guessPratique('sortie.gpx')).toBeNull();
  });
  it('cap et rose des vents', () => {
    expect(toDirection(bearingDeg([44, 0], [44, 0.1]))).toBe('E');
    expect(toDirection(bearingDeg([44, 0], [43.9, 0]))).toBe('S');
    expect(toDirection(350)).toBe('N');
  });
  it('simplify garde les extrémités et respecte le maximum', () => {
    const line: Array<[number, number]> = Array.from({ length: 2000 }, (_, i) => [
      44 + i * 1e-4,
      Math.sin(i / 20) * 1e-3,
    ]);
    const out = simplify(line, 100);
    expect(out.length).toBeLessThanOrEqual(100);
    expect(out[0]).toEqual(line[0]);
    expect(out.at(-1)).toEqual(line.at(-1));
  });
});

describe('API parcours', () => {
  const cleanups: Array<() => unknown> = [];
  afterEach(async () => {
    for (const c of cleanups.splice(0)) await c();
  });

  async function setup() {
    const dir = mkdtempSync(join(tmpdir(), 'accmaps-gpx-'));
    const config = loadConfig({ NODE_ENV: 'test', DATABASE_PATH: ':memory:', GPX_DIR: dir });
    const db = openDb(':memory:');
    migrate(db);
    const app = await buildApp(config, db);
    cleanups.push(
      () => app.close(),
      () => db.close(),
      () => rmSync(dir, { recursive: true, force: true }),
    );
    return { app, dir };
  }
  const meta = JSON.stringify({ name: 'Boucle test', pratique: 'route', creneaux: ['mer_longue'] });
  const file = (content = gpxLoop()) => ({ name: '08112026_route_20km_80d.gpx', content });

  it('analyse : renvoie stats, tracé, profil et suggestions sans rien stocker', async () => {
    const { app, dir } = await setup();
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/parcours/analyse',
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
      pratique: 'route',
      creneaux: ['mer_courte'],
    });
    expect(readdirSync(dir)).toHaveLength(0);
  });

  it('analyse : fichier sans altitude et trace ouverte', async () => {
    const { app } = await setup();
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/parcours/analyse',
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
    ['pas du XML', 'ceci n’est pas un gpx'],
    ['pas un GPX', '<html><body/></html>'],
    ['trace vide', '<gpx><trk><trkseg/></trk></gpx>'],
  ])('analyse : refuse %s (422)', async (_n, content) => {
    const { app } = await setup();
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/parcours/analyse',
      ...(await multipart({}, file(content))),
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().code).toBe('invalid_gpx');
  });

  it('analyse : 400 sans fichier', async () => {
    const { app } = await setup();
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/parcours/analyse',
      ...(await multipart({ meta })),
    });
    expect(res.statusCode).toBe(400);
  });

  it('création : stocke le GPX sur disque, liste et relit le parcours', async () => {
    const { app, dir } = await setup();
    const content = gpxLoop();
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/parcours',
      ...(await multipart({ meta }, file(content))),
    });
    expect(res.statusCode).toBe(201);
    const p = res.json();
    expect(p).toMatchObject({
      id: 1,
      name: 'Boucle test',
      pratique: 'route',
      creneaux: ['mer_longue'],
      fileName: '08112026_route_20km_80d.gpx',
      isLoop: true,
    });
    expect(p.thumb.length).toBeLessThanOrEqual(60);

    const files = readdirSync(dir);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^[0-9a-f-]{36}\.gpx$/); // jamais le nom d'origine

    const list = (await app.inject('/api/admin/parcours')).json();
    expect(list.parcours).toHaveLength(1);
    expect(list.parcours[0]).not.toHaveProperty('track');
    const one = (await app.inject('/api/admin/parcours/1')).json();
    expect(one.track.length).toBeGreaterThan(10);
    expect((await app.inject('/api/admin/parcours/99')).statusCode).toBe(404);
    expect((await app.inject('/api/admin/parcours/abc')).statusCode).toBe(404);

    // le nom proposé pour le suivant avance
    const next = await app.inject({
      method: 'POST',
      url: '/api/admin/parcours/analyse',
      ...(await multipart({}, file())),
    });
    expect(next.json().suggestions.name).toBe('Parcours 002');
  });

  it('création : refuse un doublon (409) sans écrire de second fichier', async () => {
    const { app, dir } = await setup();
    const send = async () =>
      app.inject({
        method: 'POST',
        url: '/api/admin/parcours',
        ...(await multipart({ meta }, file())),
      });
    expect((await send()).statusCode).toBe(201);
    const dup = await send();
    expect(dup.statusCode).toBe(409);
    expect(dup.json()).toMatchObject({ code: 'duplicate', existingId: 1 });
    expect(readdirSync(dir)).toHaveLength(1);
  });

  it.each([
    ['sans meta', undefined],
    ['nom vide', JSON.stringify({ name: ' ', pratique: 'route', creneaux: [] })],
    ['pratique inconnue', JSON.stringify({ name: 'x', pratique: 'vélo', creneaux: [] })],
    ['créneau inconnu', JSON.stringify({ name: 'x', pratique: 'route', creneaux: ['nuit'] })],
  ])('création : refuse des infos invalides (%s)', async (_n, m) => {
    const { app, dir } = await setup();
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/parcours',
      ...(await multipart(m ? { meta: m } : {}, file())),
    });
    expect(res.statusCode).toBe(400);
    expect(readdirSync(dir)).toHaveLength(0);
  });

  it('création : un GPX invalide n’écrit rien sur disque', async () => {
    const { app, dir } = await setup();
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/parcours',
      ...(await multipart({ meta }, file('<gpx/>'))),
    });
    expect(res.statusCode).toBe(422);
    expect(readdirSync(dir)).toHaveLength(0);
  });

  it('refuse un fichier de plus de 10 Mo (413)', async () => {
    const { app } = await setup();
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/parcours/analyse',
      ...(await multipart({}, file(`<gpx>${' '.repeat(10 * 1024 * 1024 + 10)}</gpx>`))),
    });
    expect(res.statusCode).toBe(413);
  });
});
