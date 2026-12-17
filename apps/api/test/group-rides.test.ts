import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Discipline } from '@accmaps/shared';
import { planAutofill, emptySlots } from '../src/group-rides/domain/autofill.js';
import { createGroupRideService } from '../src/group-rides/application/group-ride-service.js';
import type { GroupRideRepository, SlotAssignment } from '../src/group-rides/application/ports.js';
import { rideGpxFileName } from '../src/group-rides/domain/group-ride.js';
import {
  InvalidGroupRideError,
  GroupRideRouteNotFoundError,
  GroupRideSlotEmptyError,
  PastGroupRideError,
  RouteDisciplineMismatchError,
} from '../src/group-rides/domain/errors.js';
import { APP_MIGRATIONS_DIR, migrate, openDb } from '../src/db.js';
import { authed, createTestApp, login } from './helpers.js';

const today = () => '2026-01-04'; // horizon: Sunday 2027-01-10

/** Use cases tested with an in-memory fake: no HTTP, no SQLite. */
function fakeRepo(routes: Record<number, Discipline>) {
  const written: SlotAssignment[] = [];
  const repo: GroupRideRepository = {
    list: () => [
      {
        discipline: 'road',
        date: '2026-01-07',
        day: 'wed',
        routes: [{ slot: 'wed_short', route: { id: 1 } as never }],
      },
      {
        discipline: 'road',
        date: '2026-01-10',
        day: 'sat',
        routes: [{ slot: 'sat', route: { id: 2 } as never }],
      },
    ],
    setRoute(discipline, a) {
      written.push(a);
      return { discipline, date: a.date, day: a.day, routes: [] };
    },
    clearSlot: () => false,
    writeAll(_d, items) {
      written.push(...items);
      return { created: items.length, replaced: 0, skipped: 0 };
    },
    routeUsage: () => [],
    autofillCandidates: () => [],
    clearRange: () => 0,
    upcomingRoutes: () => [],
    removeRouteFromUpcoming: () => [],
    routeDiscipline: (id) => routes[id],
  };
  return { repo, written };
}

describe('group ride service', () => {
  it('assigns a route to a slot on the right weekday', () => {
    const { repo, written } = fakeRepo({ 1: 'road' });
    const service = createGroupRideService({ repo, today });
    service.setRoute('road', '2027-01-04', 'mon', 1); // Monday
    service.setRoute('road', '2027-01-06', 'wed_short', 1); // Wednesday
    service.setRoute('road', '2027-01-09', 'sat', 1); // Saturday
    service.setRoute('road', '2027-01-10', 'sun_short', 1); // Sunday
    expect(written.map((w) => w.day)).toEqual(['mon', 'wed', 'sat', 'sun']);
  });

  it('names the GPX of a single-ride day without a length', () => {
    expect(rideGpxFileName('2027-01-04', 'mon')).toBe('ACC_04012027.gpx');
    expect(rideGpxFileName('2027-01-09', 'sat')).toBe('ACC_09012027.gpx');
    expect(rideGpxFileName('2027-01-06', 'wed_short')).toBe('ACC_06012027_court.gpx');
    expect(rideGpxFileName('2027-01-10', 'sun_long')).toBe('ACC_10012027_long.gpx');
  });

  it('only schedules the Monday slot on a Monday', () => {
    const service = createGroupRideService({ repo: fakeRepo({ 1: 'road' }).repo, today });
    expect(() => service.setRoute('road', '2027-01-05', 'mon', 1)).toThrow(InvalidGroupRideError);
    expect(() => service.setRoute('road', '2027-01-04', 'wed_short', 1)).toThrow(
      InvalidGroupRideError,
    );
  });

  it('keeps Saturday and Sunday apart', () => {
    const service = createGroupRideService({ repo: fakeRepo({ 1: 'road' }).repo, today });
    expect(() => service.setRoute('road', '2027-01-10', 'sat', 1)).toThrow(InvalidGroupRideError);
    expect(() => service.setRoute('road', '2027-01-09', 'sun_short', 1)).toThrow(
      InvalidGroupRideError,
    );
    expect(() => service.setRoute('road', '2027-01-07', 'wed_short', 1)).toThrow(
      InvalidGroupRideError,
    );
  });

  it('rejects dates that do not exist', () => {
    const service = createGroupRideService({ repo: fakeRepo({ 1: 'road' }).repo, today });
    expect(() => service.setRoute('road', '2027-02-31', 'wed_short', 1)).toThrow(
      InvalidGroupRideError,
    );
    expect(() => service.list('road', '2027-13-01', '2027-14-01')).toThrow(InvalidGroupRideError);
  });

  it('rejects an unknown route and a route of another discipline', () => {
    const service = createGroupRideService({ repo: fakeRepo({ 1: 'gravel' }).repo, today });
    expect(() => service.setRoute('road', '2027-01-06', 'wed_short', 99)).toThrow(
      GroupRideRouteNotFoundError,
    );
    expect(() => service.setRoute('road', '2027-01-06', 'wed_short', 1)).toThrow(
      RouteDisciplineMismatchError,
    );
  });

  it('refuses to empty an empty slot', () => {
    const service = createGroupRideService({ repo: fakeRepo({}).repo, today });
    expect(() => service.clearSlot('road', '2027-01-06', 'wed_short')).toThrow(
      GroupRideSlotEmptyError,
    );
  });

  it('rejects an inverted or oversized period', () => {
    const service = createGroupRideService({ repo: fakeRepo({}).repo, today });
    expect(() => service.list('road', '2027-02-01', '2027-01-01')).toThrow(InvalidGroupRideError);
    expect(() => service.list('road', '2025-01-01', '2027-01-01')).toThrow(InvalidGroupRideError);
  });

  it('duplicates a range by a whole number of weeks, keeping weekdays', () => {
    const { repo, written } = fakeRepo({});
    const service = createGroupRideService({ repo, today });
    const result = service.duplicate({
      discipline: 'road',
      from: '2026-01-05',
      to: '2026-01-11',
      targetFrom: '2027-01-04', // 52 weeks later
    });
    expect(result.created).toBe(2);
    expect(written).toEqual([
      { date: '2027-01-06', day: 'wed', slot: 'wed_short', routeId: 1 },
      { date: '2027-01-09', day: 'sat', slot: 'sat', routeId: 2 },
    ]);
  });

  it('treats past group rides as read-only', () => {
    const service = createGroupRideService({ repo: fakeRepo({ 1: 'road' }).repo, today });
    expect(() => service.setRoute('road', '2024-12-29', 'sun_short', 1)).toThrow(
      PastGroupRideError,
    );
    expect(() => service.clearSlot('road', '2024-12-29', 'sun_short')).toThrow(PastGroupRideError);
    // the day itself is still open
    expect(() => service.setRoute('road', '2026-01-07', 'wed_short', 1)).not.toThrow();
    expect(() =>
      service.duplicate({
        discipline: 'road',
        from: '2026-01-05',
        to: '2026-01-11',
        targetFrom: '2024-12-30',
      }),
    ).toThrow(PastGroupRideError);
  });

  it('refuses a copy that is not whole weeks, or that goes nowhere', () => {
    const service = createGroupRideService({ repo: fakeRepo({}).repo, today });
    const base = { discipline: 'road' as const, from: '2026-01-05', to: '2026-01-11' };
    expect(() => service.duplicate({ ...base, targetFrom: '2027-01-05' })).toThrow(
      InvalidGroupRideError,
    );
    expect(() => service.duplicate({ ...base, targetFrom: '2026-01-05' })).toThrow(
      InvalidGroupRideError,
    );
  });
});

describe('weekend slots migration', () => {
  it('turns weekend slots into Saturday and Sunday slots', () => {
    const db = openDb(':memory:');
    migrate(db, APP_MIGRATIONS_DIR);
    const ins = db.prepare(
      `INSERT INTO routes (name, discipline, slots, file_name, file_key, file_sha256, file_size,
         distance_m, outbound_direction, is_loop, point_count, track, thumb, profile)
       VALUES (?, 'road', ?, 'a.gpx', ?, ?, 1, 1, 'N', 1, 1, '[]', '[]', '[]')`,
    );
    ins.run('legacy', JSON.stringify(['wed_short', 'weekend_short', 'weekend_long']), 'k1', 's1');
    // 0004 already ran on the empty table: replay it on the legacy row (it is idempotent)
    db.exec(readFileSync(join(APP_MIGRATIONS_DIR, '0004_split_weekend_slots.sql'), 'utf8'));
    const row = db.prepare('SELECT slots FROM routes').get() as { slots: string };
    expect(JSON.parse(row.slots)).toEqual([
      'wed_short',
      'sat_short',
      'sun_short',
      'sat_long',
      'sun_long',
    ]);
    db.close();
  });
});

describe('single Saturday ride migration', () => {
  it('merges the Saturday slots of routes and group rides into `sat`', () => {
    // Everything up to 0006 in a scratch folder, then 0007 on the data written in between
    const before = mkdtempSync(join(tmpdir(), 'accmaps-mig-'));
    for (const f of readdirSync(APP_MIGRATIONS_DIR).filter((f) => f < '0007')) {
      copyFileSync(join(APP_MIGRATIONS_DIR, f), join(before, f));
    }
    const db = openDb(':memory:');
    migrate(db, before);
    rmSync(before, { recursive: true });
    const ins = db.prepare(
      `INSERT INTO routes (name, discipline, slots, file_name, file_key, file_sha256, file_size,
         distance_m, outbound_direction, is_loop, point_count, track, thumb, profile)
       VALUES (?, 'road', ?, 'a.gpx', ?, ?, 1, 1, 'N', 1, 1, '[]', '[]', '[]')`,
    );
    ins.run(
      'both',
      JSON.stringify(['wed_short', 'sat_short', 'sun_short', 'sat_long']),
      'k1',
      's1',
    );
    ins.run('long', JSON.stringify(['sat_long', 'sun_long']), 'k2', 's2');
    ins.run('none', JSON.stringify(['wed_long']), 'k3', 's3');
    db.exec(
      `INSERT INTO group_rides (id, discipline, date, day) VALUES
         (1, 'road', '2026-01-10', 'sat'), (2, 'road', '2026-01-17', 'sat'), (3, 'road', '2026-01-18', 'sun');
       INSERT INTO group_ride_routes (group_ride_id, slot, route_id) VALUES
         (1, 'sat_short', 1), (1, 'sat_long', 2), (2, 'sat_long', 2), (3, 'sun_short', 1);
       INSERT INTO slack_settings (discipline, day, channel_id, channel_name, send_offset_days, send_time, template, updated_at)
       VALUES ('road', 'sat', 'C1', 'c', 1, '18:00', 'Courte : {parcours_court}', '2026-01-01T00:00:00Z'),
              ('road', 'sun', 'C1', 'c', 1, '12:00', 'Courte : {parcours_court}', '2026-01-01T00:00:00Z');`,
    );
    db.exec(readFileSync(join(APP_MIGRATIONS_DIR, '0007_single_saturday_ride.sql'), 'utf8'));

    const slots = (
      db.prepare('SELECT slots FROM routes ORDER BY id').all() as { slots: string }[]
    ).map((r) => JSON.parse(r.slots));
    expect(slots).toEqual([['wed_short', 'sat', 'sun_short'], ['sat', 'sun_long'], ['wed_long']]);
    const rides = db
      .prepare(
        'SELECT group_ride_id AS g, slot, route_id AS r FROM group_ride_routes ORDER BY g, slot',
      )
      .all();
    // Both Saturday routes of ride 1: the short one is kept
    expect(rides).toEqual([
      { g: 1, slot: 'sat', r: 1 },
      { g: 2, slot: 'sat', r: 2 },
      { g: 3, slot: 'sun_short', r: 1 },
    ]);
    const templates = db.prepare('SELECT day, template FROM slack_settings ORDER BY day').all() as {
      day: string;
      template: string;
    }[];
    expect(templates[0]!.template).toContain('{parcours}');
    expect(templates[1]!.template).toBe('Courte : {parcours_court}');
    db.close();
  });
});

describe('Monday ride migration', () => {
  it('keeps the existing group rides and slots, and accepts the Monday day and slot', () => {
    const before = mkdtempSync(join(tmpdir(), 'accmaps-mig-'));
    for (const f of readdirSync(APP_MIGRATIONS_DIR).filter((f) => f < '0008')) {
      copyFileSync(join(APP_MIGRATIONS_DIR, f), join(before, f));
    }
    const db = openDb(':memory:');
    migrate(db, before);
    rmSync(before, { recursive: true });
    db.exec(
      `INSERT INTO routes (name, discipline, slots, file_name, file_key, file_sha256, file_size,
         distance_m, outbound_direction, is_loop, point_count, track, thumb, profile)
       VALUES ('r', 'road', '[]', 'a.gpx', 'k', 's', 1, 1, 'N', 1, 1, '[]', '[]', '[]');
       INSERT INTO group_rides (id, discipline, date, day) VALUES (7, 'road', '2027-01-06', 'wed'), (9, 'road', '2027-01-09', 'sat');
       INSERT INTO group_ride_routes (group_ride_id, slot, route_id) VALUES (7, 'wed_short', 1), (7, 'wed_long', 1), (9, 'sat', 1);
       INSERT INTO slack_settings (discipline, day, channel_id, channel_name, send_offset_days, send_time, template, updated_at)
       VALUES ('road', 'sat', 'C1', 'c', 1, '18:00', 'Parcours : {parcours}', '2026-01-01T00:00:00Z');`,
    );

    // The same transaction as the real migration runner (foreign keys are on)
    migrate(db, APP_MIGRATIONS_DIR);

    expect(db.prepare('SELECT id, day FROM group_rides ORDER BY id').all()).toEqual([
      { id: 7, day: 'wed' },
      { id: 9, day: 'sat' },
    ]);
    // Dropping `group_rides` must not have cascaded into the slots
    expect(
      db.prepare('SELECT group_ride_id AS g, slot FROM group_ride_routes ORDER BY g, slot').all(),
    ).toEqual([
      { g: 7, slot: 'wed_long' },
      { g: 7, slot: 'wed_short' },
      { g: 9, slot: 'sat' },
    ]);
    expect(db.prepare('SELECT day, template FROM slack_settings').all()).toEqual([
      { day: 'sat', template: 'Parcours : {parcours}' },
    ]);

    db.exec(
      `INSERT INTO group_rides (discipline, date, day) VALUES ('road', '2027-01-04', 'mon');
       INSERT INTO group_ride_routes (group_ride_id, slot, route_id)
       VALUES ((SELECT id FROM group_rides WHERE day = 'mon'), 'mon', 1);
       INSERT INTO slack_settings (discipline, day, channel_id, channel_name, send_offset_days, send_time, template, updated_at)
       VALUES ('road', 'mon', 'C1', 'c', 1, '18:00', '{parcours}', '2026-01-01T00:00:00Z');`,
    );
    expect(() =>
      db.exec(
        `INSERT INTO group_rides (discipline, date, day) VALUES ('road', '2027-01-05', 'tue')`,
      ),
    ).toThrow();
    db.close();
  });
});

function gpx(lonShift: number): string {
  const pts = Array.from({ length: 60 }, (_, i) => {
    const a = (2 * Math.PI * i) / 59;
    return `<trkpt lat="${(44.84 + 0.02 * Math.sin(a)).toFixed(6)}" lon="${(-0.58 + lonShift + 0.03 * Math.cos(a)).toFixed(6)}"><ele>${20 + i}</ele></trkpt>`;
  });
  return `<?xml version="1.0"?><gpx version="1.1" creator="t"><trk><trkseg>${pts.join('')}</trkseg></trk></gpx>`;
}

describe('group rides API', () => {
  const cleanups: Array<() => unknown> = [];
  afterEach(async () => {
    for (const c of cleanups.splice(0)) await c();
  });

  async function setup(today?: string) {
    // Default "today" keeps the 2027 dates used below inside the 12-month planning horizon
    const t = await createTestApp(today ?? '2026-12-03');
    cleanups.push(t.close);
    const api = authed(t.app, await login(t.app));
    const create = async (name: string, shift: number, discipline: Discipline = 'road') => {
      const fd = new FormData();
      fd.append('meta', JSON.stringify({ name, discipline, slots: ['wed_short'] }));
      fd.append('file', new Blob([gpx(shift)], { type: 'application/gpx+xml' }), `${name}.gpx`);
      const res = new Response(fd);
      const created = await api({
        method: 'POST',
        url: '/api/admin/routes',
        payload: Buffer.from(await res.arrayBuffer()),
        headers: { 'content-type': res.headers.get('content-type')! },
      });
      return (created.json() as { id: number }).id;
    };
    const put = (slot: string, routeId: number, date: string, discipline = 'road') =>
      api({
        method: 'PUT',
        url: `/api/admin/group-rides/${discipline}/${date}/slots/${slot}`,
        payload: { routeId },
      });
    const list = async (from: string, to: string, discipline = 'road') =>
      (
        (
          await api(`/api/admin/group-rides?discipline=${discipline}&from=${from}&to=${to}`)
        ).json() as {
          groupRides: Array<{
            date: string;
            day: string;
            routes: Array<{ slot: string; route: { id: number } }>;
          }>;
        }
      ).groupRides;
    return { app: t.app, api, create, put, list, dir: t.dir };
  }

  it('requires a session', async () => {
    const { app } = await setup();
    const res = await app.inject({
      url: '/api/admin/group-rides?discipline=road&from=2027-01-01&to=2027-01-31',
    });
    expect(res.statusCode).toBe(401);
  });

  it('assigns, lists, replaces and clears routes', async () => {
    const { api, create, put, list } = await setup();
    const a = await create('Parcours A', 0);
    const b = await create('Parcours B', 0.1);

    expect((await put('wed_long', b, '2027-01-06')).statusCode).toBe(200);
    const res = await put('wed_short', a, '2027-01-06');
    expect(res.json()).toMatchObject({ discipline: 'road', date: '2027-01-06', day: 'wed' });
    // short first, whatever the insertion order
    expect((res.json() as { routes: Array<{ slot: string }> }).routes.map((r) => r.slot)).toEqual([
      'wed_short',
      'wed_long',
    ]);

    await put('wed_short', b, '2027-01-06'); // replacing keeps one route per slot
    const groupRides = await list('2027-01-01', '2027-01-31');
    expect(groupRides).toHaveLength(1);
    expect(groupRides[0]!.routes.map((r) => r.route.id)).toEqual([b, b]);
    expect(await list('2027-02-01', '2027-02-28')).toEqual([]);

    await put('mon', a, '2027-01-11');
    expect((await list('2027-01-11', '2027-01-11')).map((o) => o.day)).toEqual(['mon']);
    expect((await put('mon', a, '2027-01-12')).statusCode).toBe(400); // Tuesday
    await put('sat', a, '2027-01-09');
    await put('sun_long', a, '2027-01-10');
    expect((await list('2027-01-09', '2027-01-10')).map((o) => o.day)).toEqual(['sat', 'sun']);

    const usage = await api('/api/admin/group-rides/route-usage');
    expect((usage.json() as { usage: unknown[] }).usage).toEqual(
      expect.arrayContaining([{ routeId: a, lastDate: '2027-01-11', upcomingCount: 3 }]),
    );

    // clearing the last route removes the group ride
    for (const slot of ['wed_short', 'wed_long']) {
      const del = await api({
        method: 'DELETE',
        url: `/api/admin/group-rides/road/2027-01-06/slots/${slot}`,
      });
      expect(del.statusCode).toBe(204);
    }
    expect(await list('2027-01-01', '2027-01-07')).toEqual([]);
    const again = await api({
      method: 'DELETE',
      url: '/api/admin/group-rides/road/2027-01-06/slots/wed_long',
    });
    expect(again.statusCode).toBe(404);
  });

  it('autofills the holes of a period without touching manual choices', async () => {
    const { api, create, put, list } = await setup();
    const a = await create('Parcours A', 0);
    const b = await create('Parcours B', 0.1);
    await put('wed_short', a, '2027-01-06'); // manual choice

    const auto = (payload: object) =>
      api({ method: 'POST', url: '/api/admin/group-rides/autofill', payload });
    const res = await auto({ discipline: 'road', from: '2027-01-01', to: '2027-01-31' });
    expect(res.statusCode).toBe(200);
    // 4 Wednesdays: the manual one is kept, the 3 others are filled (only wed_short suits a route)
    expect((res.json() as { filled: number }).filled).toBe(3);
    const wednesdays = (await list('2027-01-01', '2027-01-31')).map((o) => [
      o.date,
      o.routes.map((r) => r.route.id),
    ]);
    expect(wednesdays).toEqual([
      ['2027-01-06', [a]],
      ['2027-01-13', [b]], // never scheduled first
      ['2027-01-20', [a]], // then the one scheduled longest ago
      ['2027-01-27', [b]],
    ]);
    // a second run has nothing left to fill that a route suits
    expect(
      (
        (await auto({ discipline: 'road', from: '2027-01-01', to: '2027-01-31' })).json() as {
          filled: number;
        }
      ).filled,
    ).toBe(0);
    const preview = await api(
      '/api/admin/group-rides/autofill-preview?discipline=road&from=2027-01-01&to=2027-01-31',
    );
    expect(preview.statusCode).toBe(200);
    const wedShort = (preview.json() as { slots: { slot: string }[] }).slots.find(
      (s) => s.slot === 'wed_short',
    );
    expect(wedShort).toMatchObject({ routes: 2, empty: 0 });
    expect((await auto({ discipline: 'road', from: 'bad', to: '2027-01-31' })).statusCode).toBe(
      400,
    );
  });

  it('clears a period from today on, keeping the past and other calendars', async () => {
    const { api, create, put, list } = await setup('2027-01-08');
    const a = await create('Parcours A', 0);
    const gravel = await create('Gravel A', 0.2, 'gravel');
    await put('wed_short', a, '2027-01-13');
    await put('wed_short', a, '2027-01-20');
    await put('wed_short', gravel, '2027-01-13', 'gravel');

    const clear = (payload: object) =>
      api({ method: 'POST', url: '/api/admin/group-rides/clear', payload });
    const res = await clear({ discipline: 'road', from: '2027-01-01', to: '2027-01-31' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ removed: 2 });
    expect(await list('2027-01-01', '2027-01-31')).toEqual([]);
    expect(await list('2027-01-01', '2027-01-31', 'gravel')).toHaveLength(1);
    expect((await clear({ discipline: 'road', from: '2027-02-01', to: 'bad' })).statusCode).toBe(
      400,
    );
  });

  it('the planning does not need the GPX files: a route whose file is gone is still listed', async () => {
    const { create, put, list, api, dir } = await setup();
    const a = await create('Parcours A', 0);
    await put('wed_short', a, '2027-01-06');
    for (const f of readdirSync(dir)) rmSync(join(dir, f));
    expect((await list('2027-01-01', '2027-01-31'))[0]!.routes[0]!.route.id).toBe(a);
    expect((await api('/api/admin/group-rides/route-usage')).statusCode).toBe(200);
    // still protected against deletion while scheduled
    expect((await api({ method: 'DELETE', url: `/api/admin/routes/${a}` })).statusCode).toBe(409);
  });

  it('keeps one calendar per discipline', async () => {
    const { create, put, list } = await setup();
    const road = await create('Route 1', 0, 'road');
    const gravel = await create('Gravel 1', 0.2, 'gravel');

    expect((await put('wed_short', road, '2027-01-06', 'road')).statusCode).toBe(200);
    expect((await put('wed_short', gravel, '2027-01-06', 'gravel')).statusCode).toBe(200);
    // a route belongs to the calendar of its own discipline
    const wrong = await put('wed_long', gravel, '2027-01-06', 'road');
    expect(wrong.statusCode).toBe(422);
    expect(wrong.json()).toMatchObject({ code: 'discipline_mismatch' });

    expect((await list('2027-01-01', '2027-01-31', 'road'))[0]!.routes[0]!.route.id).toBe(road);
    expect((await list('2027-01-01', '2027-01-31', 'gravel'))[0]!.routes[0]!.route.id).toBe(gravel);
    expect(await list('2027-01-01', '2027-01-31', 'mtb')).toEqual([]);
  });

  it('refuses to plan beyond the end of the week 12 months from now', async () => {
    // Thursday of week 49 2026: the last plannable day is Sunday of week 48 2027
    const { api, create, put } = await setup('2026-12-03');
    const a = await create('Parcours A', 0);
    expect((await put('sun_short', a, '2027-12-05')).statusCode).toBe(200);
    const late = await put('wed_short', a, '2027-12-08');
    expect(late.statusCode).toBe(409);
    expect(late.json()).toMatchObject({ code: 'beyond_planning_horizon' });
    const auto = await api({
      method: 'POST',
      url: '/api/admin/group-rides/autofill',
      payload: { discipline: 'road', from: '2027-12-01', to: '2027-12-12' },
    });
    expect(auto.statusCode).toBe(409);
  });

  it('refuses to change a past group ride but still lists it', async () => {
    const { api, create, put, list } = await setup('2025-01-01');
    const a = await create('Parcours A', 0);
    expect((await put('wed_short', a, '2025-01-01')).statusCode).toBe(200); // today: open
    const past = await put('wed_short', a, '2024-12-25');
    expect(past.statusCode).toBe(409);
    expect(past.json()).toMatchObject({ code: 'past_group_ride' });
    const del = await api({
      method: 'DELETE',
      url: '/api/admin/group-rides/road/2025-01-01/slots/wed_short',
    });
    expect(del.statusCode).toBe(204);
    expect(await list('2024-12-01', '2024-12-31')).toEqual([]);
  });

  it('reports invalid requests', async () => {
    const { api, create, put } = await setup();
    const a = await create('Parcours A', 0);
    expect((await put('wed_short', a, '2027-01-07')).statusCode).toBe(400); // Thursday
    expect((await put('sat', a, '2027-01-10')).statusCode).toBe(400); // Sunday
    expect((await put('nope', a, '2027-01-06')).statusCode).toBe(400);
    expect((await put('wed_short', a, '2027-01-06', 'bmx')).statusCode).toBe(400);
    expect((await put('wed_short', 999, '2027-01-06')).statusCode).toBe(404);
    expect(
      (
        await api({
          method: 'PUT',
          url: '/api/admin/group-rides/road/2027-01-06/slots/wed_short',
          payload: {},
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (await api('/api/admin/group-rides?discipline=road&from=bad&to=2027-01-31')).statusCode,
    ).toBe(400);
    expect((await api('/api/admin/group-rides?from=2027-01-01&to=2027-01-31')).statusCode).toBe(
      400,
    );
  });

  it('duplicates a season onto the next one and keeps the source', async () => {
    const { api, create, put, list } = await setup('2026-01-04');
    const a = await create('Parcours A', 0);
    const b = await create('Parcours B', 0.1);
    await put('wed_short', a, '2026-01-07');
    await put('sat', b, '2026-01-10');
    await put('sun_short', a, '2026-01-11');

    const dup = (payload: object) =>
      api({ method: 'POST', url: '/api/admin/group-rides/duplicate', payload });
    const body = {
      discipline: 'road',
      from: '2026-01-05',
      to: '2026-01-11',
      targetFrom: '2027-01-04',
    };

    const res = await dup(body);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ created: 3, replaced: 0, skipped: 0 });
    const copied = await list('2027-01-01', '2027-01-31');
    expect(copied.map((o) => [o.date, o.day])).toEqual([
      ['2027-01-06', 'wed'],
      ['2027-01-09', 'sat'],
      ['2027-01-10', 'sun'],
    ]);
    expect(await list('2026-01-01', '2026-01-31')).toHaveLength(3); // history untouched

    // second copy: everything already there → skipped, unless asked to replace
    expect((await dup(body)).json()).toEqual({ created: 0, replaced: 0, skipped: 3 });
    await put('wed_short', b, '2027-01-06');
    expect((await dup({ ...body, onConflict: 'replace' })).json()).toEqual({
      created: 0,
      replaced: 3,
      skipped: 0,
    });
    expect((await list('2027-01-06', '2027-01-06'))[0]!.routes[0]!.route.id).toBe(a);

    // other discipline's calendar is untouched
    expect(await list('2027-01-01', '2027-01-31', 'gravel')).toEqual([]);
    // not whole weeks → refused
    expect((await dup({ ...body, targetFrom: '2027-01-05' })).statusCode).toBe(400);
  });

  it('refuses to delete a route that was scheduled, even in the past', async () => {
    const { api, create, put } = await setup('2019-01-01');
    const a = await create('Parcours A', 0);
    await put('wed_short', a, '2020-01-01'); // a past group ride: history
    const del = await api({ method: 'DELETE', url: `/api/admin/routes/${a}` });
    expect(del.statusCode).toBe(409);
    expect(del.json()).toMatchObject({ code: 'route_in_use' });

    await api({ method: 'DELETE', url: '/api/admin/group-rides/road/2020-01-01/slots/wed_short' });
    expect((await api({ method: 'DELETE', url: `/api/admin/routes/${a}` })).statusCode).toBe(204);
  });
});

describe('autofill', () => {
  const week = [
    { date: '2027-01-06', day: 'wed' as const },
    { date: '2027-01-09', day: 'sat' as const },
    { date: '2027-01-10', day: 'sun' as const },
  ];

  it('lists empty slots in order, skipping taken ones', () => {
    const slots = emptySlots(week, new Set(['2027-01-06|wed_long']));
    expect(slots.map((s) => s.slot)).toEqual(['wed_short', 'sat', 'sun_short', 'sun_long']);
  });

  it('proposes never-scheduled routes first, then the oldest, matching the slot', () => {
    const plan = planAutofill(
      emptySlots(week.slice(0, 1), new Set()),
      [
        { id: 1, slots: ['wed_short'], lastDate: '2026-12-01' },
        { id: 2, slots: ['wed_short'], lastDate: null },
        { id: 3, slots: ['wed_short'], lastDate: '2026-06-01' },
        { id: 4, slots: ['sat'], lastDate: null }, // wrong slot
      ],
      new Set(),
    );
    expect(plan.map((p) => [p.slot, p.routeId])).toEqual([['wed_short', 2]]);
  });

  it('rotates: a route used in the window goes to the back of the queue', () => {
    const wednesdays = ['2027-01-06', '2027-01-13', '2027-01-20'].map((date) => ({
      date,
      day: 'wed' as const,
    }));
    const plan = planAutofill(
      emptySlots(
        wednesdays,
        new Set(['2027-01-06|wed_long', '2027-01-13|wed_long', '2027-01-20|wed_long']),
      ),
      [
        { id: 1, slots: ['wed_short'], lastDate: '2026-12-01' },
        { id: 2, slots: ['wed_short'], lastDate: null },
      ],
      new Set(),
    );
    expect(plan.map((p) => p.routeId)).toEqual([2, 1, 2]);
  });

  it('never puts the same route twice on one date and skips slots nobody suits', () => {
    const plan = planAutofill(
      emptySlots(week.slice(0, 1), new Set()),
      [{ id: 1, slots: ['wed_short', 'wed_long'], lastDate: null }],
      new Set(),
    );
    expect(plan).toHaveLength(1);
    const busy = planAutofill(
      emptySlots(week.slice(0, 1), new Set()),
      [{ id: 1, slots: ['wed_short'], lastDate: null }],
      new Set(['2027-01-06|1']),
    );
    expect(busy).toEqual([]);
  });

  it('service clears no earlier than today and does nothing for a past period', () => {
    const { repo } = fakeRepo({});
    const calls: [string, string][] = [];
    repo.clearRange = (_d, from, to) => (calls.push([from, to]), 3);
    const service = createGroupRideService({ repo, today: () => '2027-01-06' });
    expect(service.clearPeriod('road', '2027-01-01', '2027-01-31')).toEqual({ removed: 3 });
    expect(service.clearPeriod('road', '2026-11-01', '2026-12-31')).toEqual({ removed: 0 });
    expect(calls).toEqual([['2027-01-06', '2027-01-31']]);
  });

  it('previews routes available and empty slots per slot type', () => {
    const { repo } = fakeRepo({});
    repo.list = () => [];
    repo.autofillCandidates = () => [
      { id: 1, slots: ['wed_short', 'wed_long'], lastDate: null },
      { id: 2, slots: ['wed_short'], lastDate: null },
    ];
    const service = createGroupRideService({ repo, today: () => '2027-01-06' });
    // Two Wednesdays (6th and 13th), no weekend day in 2027-01-06..2027-01-13 except 9th, 10th
    const { slots } = service.autofillPreview('road', '2027-01-04', '2027-01-13');
    const by = Object.fromEntries(slots.map((s) => [s.slot, [s.routes, s.empty]]));
    expect(by).toMatchObject({
      wed_short: [2, 2],
      wed_long: [1, 2],
      sat: [0, 1],
      sun_long: [0, 1],
    });
  });

  it('service fills only holes from today on and reports what stayed empty', () => {
    const { repo, written } = fakeRepo({});
    repo.list = () => [
      {
        discipline: 'road',
        date: '2027-01-06',
        day: 'wed',
        routes: [{ slot: 'wed_short', route: { id: 1 } as never }],
      },
    ];
    repo.autofillCandidates = () => [
      { id: 1, slots: ['wed_short', 'wed_long'], lastDate: '2027-01-06' },
      { id: 2, slots: ['wed_long'], lastDate: null },
    ];
    const service = createGroupRideService({ repo, today: () => '2027-01-06' });
    const result = service.autofill('road', '2027-01-04', '2027-01-10');
    // Wed short is manual (kept); wed long gets route 2; the 3 weekend slots (one Saturday, two Sunday) have no candidate
    expect(written).toEqual([{ date: '2027-01-06', day: 'wed', slot: 'wed_long', routeId: 2 }]);
    expect(result).toEqual({ filled: 1, unfilled: 3 });
  });
});
