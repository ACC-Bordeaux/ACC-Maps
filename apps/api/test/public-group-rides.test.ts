import { afterEach, describe, expect, it } from 'vitest';
import { authed, createTestApp, login } from './helpers.js';

/** GPX with a 2 km climb of ~5 %, so that slopes and climbs are present. `n` makes each file unique. */
const gpx = (n: number) =>
  `<?xml version="1.0"?><gpx version="1.1" creator="test"><trk><trkseg>${Array.from(
    { length: 400 },
    (_, i) => {
      const km = i * 0.05; // 50 m apart, 0.0005° ≈ 55 m
      const ele = km < 5 ? 10 : km < 7 ? 10 + (km - 5) * 50 : 110;
      return `<trkpt lat="${(44.8 + i * 0.00045 + n * 0.1).toFixed(5)}" lon="-0.58"><ele>${ele}</ele></trkpt>`;
    },
  ).join('')}</trkseg></trk></gpx>`;

describe('member API: group ride page, filters, terrain', () => {
  const cleanups: Array<() => unknown> = [];
  afterEach(async () => {
    for (const c of cleanups.splice(0)) await c();
  });

  // 2025-01-08 is a Wednesday
  async function setup() {
    const t = await createTestApp('2025-01-01');
    cleanups.push(t.close);
    const admin = authed(t.app, await login(t.app));
    const create = async (n: number, discipline: string, slots: string[]) => {
      const fd = new FormData();
      fd.append('meta', JSON.stringify({ name: `Parcours 00${n}`, discipline, slots }));
      fd.append('file', new Blob([gpx(n)]), `orig_${n}.gpx`);
      const res = new Response(fd);
      const created = await admin({
        method: 'POST',
        url: '/api/admin/routes',
        payload: Buffer.from(await res.arrayBuffer()),
        headers: { 'content-type': res.headers.get('content-type')! },
      });
      expect(created.statusCode).toBe(201);
      return created.json().id as number;
    };
    const short = await create(1, 'road', ['wed_short']);
    const long = await create(2, 'road', ['wed_long']);
    await create(3, 'gravel', ['sat_long']);
    const put = (date: string, slot: string, routeId: number) =>
      admin({
        method: 'PUT',
        url: `/api/admin/group-rides/road/${date}/slots/${slot}`,
        payload: { routeId },
      });
    return { ...t, admin, short, long, put };
  }

  it('shows the group ride with both routes, profiles and absolute GPX links', async () => {
    const { admin, short, long, put } = await setup();
    await put('2025-01-08', 'wed_short', short);
    await put('2025-01-08', 'wed_long', long);
    const res = await admin('/api/public/group-rides/road/2025-01-08');
    expect(res.statusCode).toBe(200);
    const ride = res.json();
    expect(ride).toMatchObject({ discipline: 'road', date: '2025-01-08', day: 'wed' });
    expect(ride.routes.map((r: { slot: string }) => r.slot)).toEqual(['wed_short', 'wed_long']);
    expect(ride.routes[0].profile.length).toBeGreaterThan(10);
    expect(ride.routes[0].track.length).toBeGreaterThan(10);
    expect(ride.routes[0].gpxUrl).toBe(
      'http://localhost:3000/api/public/group-rides/road/2025-01-08/wed_short/gpx',
    );
    expect(ride.routes[0].route).not.toHaveProperty('fileName');
    expect(ride.announcement).toBeNull(); // nothing configured for Wednesday
  });

  it('downloads the GPX of a slot under the Slack attachment name, also inside the file', async () => {
    const { admin, short, long, put } = await setup();
    await put('2025-01-08', 'wed_short', short);
    await put('2025-01-08', 'wed_long', long);
    const res = await admin('/api/public/group-rides/road/2025-01-08/wed_long/gpx');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/gpx+xml');
    expect(res.headers['content-disposition']).toContain('ACC_08012025_long.gpx');
    expect(res.body).toContain('<name>ACC_08012025_long</name>');
    const shortRes = await admin('/api/public/group-rides/road/2025-01-08/wed_short/gpx');
    expect(shortRes.headers['content-disposition']).toContain('ACC_08012025_court.gpx');
  });

  it('404 group_ride_not_found for the GPX of an empty slot, a bad slot or a bad date', async () => {
    const { admin, short, put } = await setup();
    await put('2025-01-08', 'wed_short', short);
    for (const url of [
      '/api/public/group-rides/road/2025-01-08/wed_long/gpx',
      '/api/public/group-rides/road/2025-01-08/nope/gpx',
      '/api/public/group-rides/road/2025-13-45/wed_short/gpx',
    ]) {
      const res = await admin(url);
      expect(res.statusCode, url).toBe(404);
      expect(res.json().code).toBe('group_ride_not_found');
    }
  });

  it('lists the programme: only days with a route, earliest first, light rows', async () => {
    const { admin, short, long, put } = await setup();
    await put('2025-01-15', 'wed_long', long);
    await put('2025-01-08', 'wed_short', short);
    await put('2025-01-08', 'wed_long', long);
    const res = await admin('/api/public/group-rides?discipline=road');
    expect(res.statusCode).toBe(200);
    const program = res.json();
    expect(program).toMatchObject({ discipline: 'road', from: '2025-01-01' });
    expect(program.rides.map((r: { date: string }) => r.date)).toEqual([
      '2025-01-08',
      '2025-01-15',
    ]);
    expect(program.rides[0].routes.map((r: { slot: string }) => r.slot)).toEqual([
      'wed_short',
      'wed_long',
    ]);
    expect(program.rides[0].routes[0]).toEqual({
      slot: 'wed_short',
      routeId: short,
      name: 'Parcours 001',
      distanceM: expect.any(Number),
      elevationGainM: expect.any(Number),
    });
  });

  it('the programme defaults to road, honours from/to and ignores other disciplines', async () => {
    const { admin, short, long, put } = await setup();
    await put('2025-01-08', 'wed_short', short);
    await put('2025-01-15', 'wed_long', long);
    const ranged = (await admin('/api/public/group-rides?from=2025-01-10&to=2025-01-20')).json();
    expect(ranged.rides.map((r: { date: string }) => r.date)).toEqual(['2025-01-15']);
    const gravel = (await admin('/api/public/group-rides?discipline=gravel')).json();
    expect(gravel.rides).toEqual([]);
  });

  it.each([
    '/api/public/group-rides?discipline=bmx',
    '/api/public/group-rides?from=2025-13-45',
    '/api/public/group-rides?from=2025-02-01&to=2025-01-01',
    '/api/public/group-rides?from=2025-01-01&to=2027-01-01', // longer than the 400-day window
  ])('answers 400 invalid_query for the programme %s', async (url) => {
    const { admin } = await setup();
    const res = await admin(url);
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('invalid_query');
  });

  it('the programme is closed without a session', async () => {
    const { app } = await setup();
    expect((await app.inject('/api/public/group-rides')).statusCode).toBe(401);
  });

  it('shows one route only when one slot is filled', async () => {
    const { admin, long, put } = await setup();
    await put('2025-01-08', 'wed_long', long);
    const ride = (await admin('/api/public/group-rides/road/2025-01-08')).json();
    expect(ride.routes.map((r: { slot: string }) => r.slot)).toEqual(['wed_long']);
  });

  it.each([
    '/api/public/group-rides/road/2025-01-15', // nothing scheduled
    '/api/public/group-rides/road/2025-01-09', // not a ride day
    '/api/public/group-rides/road/2025-13-45', // not a date
    '/api/public/group-rides/bmx/2025-01-08', // unknown discipline
  ])('answers 404 group_ride_not_found for %s', async (url) => {
    const { admin, short, put } = await setup();
    await put('2025-01-08', 'wed_short', short);
    const res = await admin(url);
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe('group_ride_not_found');
  });

  it('is closed without a session', async () => {
    const { app } = await setup();
    expect((await app.inject('/api/public/group-rides/road/2025-01-08')).statusCode).toBe(401);
  });

  it('tells when the announcement is planned, then when it was published', async () => {
    const { admin, db, short, put } = await setup();
    await put('2025-01-08', 'wed_short', short);
    db.prepare(
      `INSERT INTO slack_settings (discipline, day, channel_id, channel_name, send_offset_days, send_time, template, updated_at)
       VALUES ('road', 'wed', 'C1', 'sorties-mercredi', 1, '18:00', 'x', '2025-01-01T00:00:00Z')`,
    ).run();
    let ride = (await admin('/api/public/group-rides/road/2025-01-08')).json();
    expect(ride.announcement).toEqual({
      channelName: 'sorties-mercredi',
      publishedAt: null,
      scheduledFor: '2025-01-07T18:00',
    });

    db.prepare(
      `INSERT INTO slack_deliveries (discipline, date, channel_id, claimed_at, message_ts)
       VALUES ('road', '2025-01-08', 'C1', '2025-01-07T17:00:02.000Z', '1736269202.000100')`,
    ).run();
    ride = (await admin('/api/public/group-rides/road/2025-01-08')).json();
    expect(ride.announcement).toEqual({
      channelName: 'sorties-mercredi',
      publishedAt: '2025-01-07T17:00:02.000Z',
      scheduledFor: null,
    });
  });

  it('a reserved but unconfirmed announcement still counts as planned', async () => {
    const { admin, db, short, put } = await setup();
    await put('2025-01-08', 'wed_short', short);
    db.prepare(
      `INSERT INTO slack_settings (discipline, day, channel_id, channel_name, send_offset_days, send_time, template, updated_at)
       VALUES ('road', 'wed', 'C1', 'sorties-mercredi', 1, '18:00', 'x', '2025-01-01T00:00:00Z')`,
    ).run();
    db.prepare(
      `INSERT INTO slack_deliveries (discipline, date, channel_id, claimed_at) VALUES ('road', '2025-01-08', 'C1', '2025-01-07T17:00:02.000Z')`,
    ).run();
    const ride = (await admin('/api/public/group-rides/road/2025-01-08')).json();
    expect(ride.announcement.publishedAt).toBeNull();
  });

  it('the route detail carries slopes and climbs, the list its outbound direction', async () => {
    const { admin, short } = await setup();
    const detail = (await admin(`/api/public/routes/${short}`)).json();
    expect(detail.slopes.below3 + detail.slopes.from3to6 + detail.slopes.above6).toBe(100);
    expect(detail.climbs).toHaveLength(1);
    expect(detail.climbs[0].gradePercent).toBeGreaterThan(3);
    const list = (await admin('/api/public/routes')).json();
    expect(list.routes[0].outboundDirection).toMatch(/^(N|NE|E|SE|S|SW|W|NW)$/);
  });

  it('filters and sorts the library from the query string', async () => {
    const { admin } = await setup();
    const names = async (qs: string) =>
      ((await admin(`/api/public/routes?${qs}`)).json().routes as Array<{ name: string }>).map(
        (r) => r.name,
      );
    expect(await names('q=003')).toEqual(['Parcours 003']);
    expect(await names('slots=wed_short,wed_long&sort=distance_asc')).toHaveLength(2);
    expect(await names('discipline=road&distanceMinKm=1')).toHaveLength(2);
    expect(await names('distanceMaxKm=1')).toEqual([]);
    expect((await admin('/api/public/routes?sort=wind&wind=N')).statusCode).toBe(200);
    for (const bad of ['sort=random', 'wind=NNE', 'slots=wed_short,xxx', 'distanceMinKm=-3']) {
      const res = await admin(`/api/public/routes?${bad}`);
      expect(res.statusCode).toBe(400);
    }
  });

  it('fills slopes and climbs of routes imported before they existed, once', async () => {
    const { admin, db, config, short } = await setup();
    db.prepare('UPDATE routes SET slopes = NULL, climbs = NULL WHERE id = ?').run(short);
    expect((await admin(`/api/public/routes/${short}`)).json().slopes).toBeNull();

    const { buildRouteService } = await import('../src/app.js');
    const service = buildRouteService(config, db);
    expect(await service.backfillTerrain()).toBe(1);
    const after = (await admin(`/api/public/routes/${short}`)).json();
    expect(after.slopes).not.toBeNull();
    expect(after.climbs).toHaveLength(1);
    expect(await service.backfillTerrain()).toBe(0); // nothing left to do
  });

  it('skips a route whose GPX file is gone during the backfill', async () => {
    const { db, config, dir, short } = await setup();
    const { readdirSync, rmSync } = await import('node:fs');
    const { join } = await import('node:path');
    for (const f of readdirSync(dir)) rmSync(join(dir, f));
    db.prepare('UPDATE routes SET slopes = NULL, climbs = NULL').run();
    const { buildRouteService } = await import('../src/app.js');
    expect(await buildRouteService(config, db).backfillTerrain()).toBe(0);
    expect(short).toBeGreaterThan(0);
  });
});
