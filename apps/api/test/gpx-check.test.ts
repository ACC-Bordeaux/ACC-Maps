import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Discipline } from '@accmaps/shared';
import { buildGpxCheck } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createGpxCheck, type GpxFiles } from '../src/group-rides/application/gpx-integrity.js';
import type { GroupRideRepository } from '../src/group-rides/application/ports.js';
import { authed, createTestApp, login } from './helpers.js';

const silentLog = { debug() {}, info() {}, warn() {}, error() {} };

/** Use case with in-memory fakes: which routes are upcoming, which files exist. */
function fakes(opts: { files: string[]; available?: boolean; throwOn?: string }) {
  const removed: number[] = [];
  const logs: string[] = [];
  const repo = {
    upcomingRoutes: () => [
      { routeId: 1, name: 'A', fileKey: 'a.gpx' },
      { routeId: 2, name: 'B', fileKey: 'b.gpx' },
    ],
    removeRouteFromUpcoming(routeId: number) {
      removed.push(routeId);
      return [{ discipline: 'road' as Discipline, date: '2027-01-06', slot: 'wed_short' as const }];
    },
  } as unknown as GroupRideRepository;
  const files: GpxFiles = {
    async exists(key) {
      if (key === opts.throwOn) throw new Error('EACCES');
      return opts.files.includes(key);
    },
    isAvailable: async () => opts.available ?? true,
  };
  const log = {
    debug: (_o: object, m: string) => logs.push(`debug: ${m}`),
    info: (_o: object, m: string) => logs.push(`info: ${m}`),
    warn: (_o: object, m: string) => logs.push(`warn: ${m}`),
    error: (_o: object, m: string) => logs.push(`error: ${m}`),
  };
  const check = createGpxCheck({ repo, files, today: () => '2027-01-01', log });
  return { check, removed, logs };
}

describe('GPX files check (use case)', () => {
  it('takes only the routes whose file is gone off the planning, and logs them', async () => {
    const { check, removed, logs } = fakes({ files: ['a.gpx'] });
    const res = await check();
    expect(removed).toEqual([2]);
    expect(res).toMatchObject({ checked: 2, skipped: false });
    expect(res.removed).toEqual([{ routeId: 2, name: 'B', slots: 1 }]);
    expect(logs).toEqual(['warn: GPX file missing: route taken off the upcoming planning']);
  });

  it('does nothing and says so when every file is there', async () => {
    const { check, removed, logs } = fakes({ files: ['a.gpx', 'b.gpx'] });
    expect((await check()).removed).toEqual([]);
    expect(removed).toEqual([]);
    expect(logs).toEqual(['debug: GPX files check: all present']);
  });

  it('skips everything when the storage looks absent or empty (volume not mounted)', async () => {
    const { check, removed, logs } = fakes({ files: [], available: false });
    const res = await check();
    expect(res.skipped).toBe(true);
    expect(removed).toEqual([]);
    expect(logs[0]).toMatch(/^error: GPX storage absent or empty/);
  });

  it('leaves a route alone when the disk cannot tell (error other than "not found")', async () => {
    const { check, removed, logs } = fakes({ files: ['a.gpx'], throwOn: 'b.gpx' });
    await check();
    expect(removed).toEqual([]);
    expect(logs).toEqual(['error: cannot check GPX file, route left untouched']);
  });
});

describe('GPX files check (real database and disk)', () => {
  const cleanups: Array<() => unknown> = [];
  afterEach(async () => {
    for (const c of cleanups.splice(0)) await c();
  });

  async function setup() {
    const t = await createTestApp('2027-01-01');
    cleanups.push(t.close);
    const api = authed(t.app, await login(t.app));
    const create = async (name: string, shift: number) => {
      const lat = (shift: number, i: number) => (44.8 + i * 0.003 + shift * 0.1).toFixed(5);
      const pts = Array.from(
        { length: 30 },
        (_, i) => `<trkpt lat="${lat(shift, i)}" lon="-0.58"><ele>${10 + (i % 5)}</ele></trkpt>`,
      ).join('');
      const fd = new FormData();
      fd.append('meta', JSON.stringify({ name, discipline: 'road', slots: ['wed_short'] }));
      fd.append('file', new Blob([`<gpx><trk><trkseg>${pts}</trkseg></trk></gpx>`]), `${name}.gpx`);
      const res = new Response(fd);
      const created = await api({
        method: 'POST',
        url: '/api/admin/routes',
        payload: Buffer.from(await res.arrayBuffer()),
        headers: { 'content-type': res.headers.get('content-type')! },
      });
      return (created.json() as { id: number }).id;
    };
    const put = (slot: string, routeId: number, date: string) =>
      api({
        method: 'PUT',
        url: `/api/admin/group-rides/road/${date}/slots/${slot}`,
        payload: { routeId },
      });
    const planning = async () =>
      (
        (
          await api('/api/admin/group-rides?discipline=road&from=2027-01-01&to=2027-03-31')
        ).json() as { groupRides: { date: string; routes: { route: { id: number } }[] }[] }
      ).groupRides.map((o) => [o.date, o.routes.map((r) => r.route.id)]);
    const check = buildGpxCheck(t.config, t.db, silentLog, () => '2027-01-01');
    return { t, api, create, put, planning, check };
  }

  it('removes a route with a missing file from every upcoming group ride, keeps the rest', async () => {
    const { t, api, create, put, planning, check } = await setup();
    const a = await create('A', 0);
    const keyA = readdirSync(t.dir)[0]!; // the only file so far is A's
    const b = await create('B', 1);
    await put('wed_short', a, '2027-01-06');
    await put('wed_short', a, '2027-01-13');
    await put('wed_short', b, '2027-01-20');
    rmSync(join(t.dir, keyA)); // A's file disappears, B's stays
    expect((await api(`/api/admin/routes/${a}`)).json().gpxMissing).toBe(true);

    const res = await check();
    const removedIds = res.removed.map((r) => r.routeId);
    expect(removedIds).toEqual([a]);
    expect(await planning()).toEqual([['2027-01-20', [b]]]); // only B's group ride is left
    // the routes themselves and a second run are untouched
    expect((await api('/api/admin/routes')).json().routes).toHaveLength(2);
    expect((await check()).removed).toEqual([]);
  });

  it('keeps past group rides and skips everything when the storage is empty', async () => {
    const { t, create, put, planning, check } = await setup();
    const a = await create('A', 0);
    await put('wed_short', a, '2027-01-06');
    for (const f of readdirSync(t.dir)) rmSync(join(t.dir, f)); // storage empty: looks like a lost volume
    const res = await check();
    expect(res.skipped).toBe(true);
    expect(await planning()).toEqual([['2027-01-06', [a]]]); // nothing was deleted
  });
});

describe('GPX_CHECK_CRON setting', () => {
  it('defaults to every 10 minutes, can be turned off, and rejects nonsense', () => {
    expect(loadConfig({ NODE_ENV: 'test' }).GPX_CHECK_CRON).toBe('*/10 * * * *');
    expect(loadConfig({ NODE_ENV: 'test', GPX_CHECK_CRON: 'off' }).GPX_CHECK_CRON).toBe('off');
    expect(loadConfig({ NODE_ENV: 'test', GPX_CHECK_CRON: '*/5 * * * *' }).GPX_CHECK_CRON).toBe(
      '*/5 * * * *',
    );
    // node-cron also accepts a leading seconds field (handy to try the check quickly in dev)
    expect(loadConfig({ NODE_ENV: 'test', GPX_CHECK_CRON: '*/10 * * * * *' }).GPX_CHECK_CRON).toBe(
      '*/10 * * * * *',
    );
    expect(() => loadConfig({ NODE_ENV: 'test', GPX_CHECK_CRON: 'tomorrow' })).toThrow(
      /GPX_CHECK_CRON/,
    );
  });
});
