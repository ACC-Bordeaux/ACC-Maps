import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { GroupRide, SlackChannel } from '@accmaps/shared';
import { buildSlackDispatch } from '../src/app.js';
import type {
  RouteGpxFiles,
  SlackDeliveryLog,
  SlackGateway,
  SlackSettingsRepository,
  StoredSlackSettings,
} from '../src/slack/application/ports.js';
import { createSlackDispatcher } from '../src/slack/application/slack-dispatcher.js';
import { createSlackService } from '../src/slack/application/slack-service.js';
import { SlackMissingScopeError, SlackNotInChannelError } from '../src/slack/domain/errors.js';
import { missingVariables, renderMessage } from '../src/slack/domain/message.js';
import { clubMoment, sendMoment } from '../src/slack/domain/schedule.js';
import { authed, createTestApp, login } from './helpers.js';

const TEMPLATE =
  'Sortie du {jour} {date}\nCourte : {parcours_court}\nLongue : {parcours_long}\nDétails : {lien}';
const CHANNELS: SlackChannel[] = [
  { id: 'C1', name: 'mercredi', isMember: true, isPrivate: false },
  { id: 'C2', name: 'test', isMember: true, isPrivate: true },
];
const silentLog = { debug() {}, info() {}, warn() {}, error() {} };

const route = (name: string, distanceM: number, gain: number | null, id = 0) =>
  ({ id, name, distanceM, elevationGainM: gain }) as never;

/** GPX files fake: every route has one, except the ids listed in `gone`. */
function fakeFiles(gone: number[] = []): RouteGpxFiles {
  return {
    async forRoutes(requests) {
      return {
        attachments: requests
          .filter((r) => !gone.includes(r.routeId))
          .map((r) => ({ filename: r.filename, content: Buffer.from(`gpx${r.routeId}`) })),
        missing: requests.map((r) => r.routeId).filter((id) => gone.includes(id)),
      };
    },
  };
}

/** Gateway fake: records the posts, can fail. */
function fakeGateway(opts: { fail?: Error } = {}) {
  const posts: { channel: string; text: string; files: string[] }[] = [];
  const gateway: SlackGateway = {
    workspace: async () => ({ name: 'ACC Bordeaux', url: 'https://acc-bordeaux.slack.com' }),
    listChannels: async () => CHANNELS,
    getChannel: async (id) => CHANNELS.find((c) => c.id === id),
    async postMessage(channel, text, attachments = []) {
      if (opts.fail) throw opts.fail;
      posts.push({ channel, text, files: attachments.map((a) => a.filename) });
      return { ts: `${posts.length}.0` };
    },
  };
  return { gateway, posts };
}

describe('message', () => {
  it('fills the variables, formats the routes in French and escapes Slack characters', () => {
    const text = renderMessage(TEMPLATE, {
      date: '2027-01-13',
      short: route('A & B <1>', 45_300, 241),
      long: route('Longue', 103_900, 1124),
      link: 'https://x.test/s',
    });
    expect(text).toBe(
      'Sortie du mercredi 13 janvier\nCourte : A &amp; B &lt;1&gt; · 45,3 km · 241 m D+\n' +
        `Longue : Longue · 103,9 km · 1${' '}124 m D+\nDétails : https://x.test/s`,
    );
  });

  it('drops the line of a missing route and the elevation of a flat-less GPX', () => {
    const text = renderMessage(TEMPLATE, {
      date: '2027-02-01',
      short: route('Plate', 30_000, null),
      link: 'l',
    });
    expect(text).toBe('Sortie du lundi 1er février\nCourte : Plate · 30,0 km\nDétails : l');
  });

  it('lists the missing variables', () => {
    expect(missingVariables('Sortie du {jour}', 'sun')).toEqual([
      '{date}',
      '{parcours_court}',
      '{parcours_long}',
      '{lien}',
    ]);
    expect(missingVariables(TEMPLATE, 'sun')).toEqual([]);
    // Saturday has a single ride: {parcours} replaces the short and long ones
    expect(missingVariables('Sortie du {jour} {date} {lien}', 'sat')).toEqual(['{parcours}']);
    expect(missingVariables(TEMPLATE, 'sat')).toEqual(['{parcours}']);
    expect(missingVariables('{jour} {date} {parcours} {lien}', 'sat')).toEqual([]);
    // Monday has a single ride too
    expect(missingVariables(TEMPLATE, 'mon')).toEqual(['{parcours}']);
    expect(missingVariables('{jour} {date} {parcours} {lien}', 'mon')).toEqual([]);
  });
});

describe('schedule', () => {
  it('computes the send moment and reads the Paris clock whatever the server zone', () => {
    expect(sendMoment('2027-01-13', 1, '18:00')).toBe('2027-01-12T18:00');
    expect(sendMoment('2027-01-13', 0, '08:30')).toBe('2027-01-13T08:30');
    expect(clubMoment(new Date('2027-01-12T17:00:00Z'))).toBe('2027-01-12T18:00'); // winter, UTC+1
    expect(clubMoment(new Date('2027-07-12T16:00:00Z'))).toBe('2027-07-12T18:00'); // summer, UTC+2
  });
});

/** In-memory settings and deliveries. */
function memory(initial: StoredSlackSettings[] = []) {
  const rows = [...initial];
  const settings: SlackSettingsRepository = {
    list: () => rows,
    save(s, now) {
      const stored = { ...s, updatedAt: now.toISOString() };
      const i = rows.findIndex((r) => r.discipline === s.discipline && r.day === s.day);
      if (i >= 0) rows[i] = stored;
      else rows.push(stored);
      return stored;
    },
    delete(d, day) {
      const i = rows.findIndex((r) => r.discipline === d && r.day === day);
      if (i >= 0) rows.splice(i, 1);
      return i >= 0;
    },
  };
  const claimed = new Set<string>();
  const deliveries: SlackDeliveryLog = {
    claim(d, date) {
      const k = `${d}/${date}`;
      if (claimed.has(k)) return false;
      claimed.add(k);
      return true;
    },
    markSent() {},
    release: (d, date) => void claimed.delete(`${d}/${date}`),
    find: () => undefined,
  };
  return { settings, deliveries, rows };
}

const wedSettings = (over: Partial<StoredSlackSettings> = {}): StoredSlackSettings => ({
  discipline: 'road',
  day: 'wed',
  channelId: 'C1',
  channelName: 'mercredi',
  sendOffsetDays: 1,
  sendTime: '18:00',
  template: TEMPLATE,
  updatedAt: '2027-01-01T00:00:00Z',
  ...over,
});

const wedRide: GroupRide = {
  discipline: 'road',
  date: '2027-01-13',
  day: 'wed',
  routes: [
    { slot: 'wed_short', route: route('Courte', 45_000, 200, 1) },
    { slot: 'wed_long', route: route('Longue', 60_000, 400, 2) },
  ],
};

describe('Slack dispatcher', () => {
  function setup(
    opts: {
      settings?: StoredSlackSettings[];
      rides?: GroupRide[];
      fail?: Error;
      gone?: number[];
    } = {},
  ) {
    const { gateway, posts } = fakeGateway({ fail: opts.fail });
    const mem = memory(opts.settings ?? [wedSettings()]);
    let instant = new Date('2027-01-12T16:59:00Z'); // 17:59 in Paris
    const dispatch = createSlackDispatcher({
      gateway,
      settings: mem.settings,
      deliveries: mem.deliveries,
      rides: {
        list: (_d, from, to) =>
          (opts.rides ?? [wedRide]).filter((r) => r.date >= from && r.date <= to),
      },
      files: fakeFiles(opts.gone),
      now: () => instant,
      publicUrl: 'https://accmaps.test/',
      privateOnly: false,
      log: silentLog,
    });
    return { dispatch, posts, at: (iso: string) => (instant = new Date(iso)) };
  }

  it('waits for the send moment, then sends once to the right channel', async () => {
    const { dispatch, posts, at } = setup();
    expect(await dispatch()).toEqual({ sent: 0, failed: 0 });
    at('2027-01-12T17:00:00Z'); // 18:00 in Paris
    expect(await dispatch()).toEqual({ sent: 1, failed: 0 });
    expect(posts).toHaveLength(1);
    expect(posts[0]!.channel).toBe('C1');
    expect(posts[0]!.text).toContain('Sortie du mercredi 13 janvier');
    expect(posts[0]!.text).toContain('https://accmaps.test/sorties/road/2027-01-13');
    at('2027-01-12T17:01:00Z');
    expect(await dispatch()).toEqual({ sent: 0, failed: 0 }); // never twice
  });

  it('ignores other days, unconfigured disciplines and rides already past', async () => {
    const sat: GroupRide = { ...wedRide, date: '2027-01-16', day: 'sat' };
    const gravel: GroupRide = { ...wedRide, discipline: 'gravel' };
    const past: GroupRide = { ...wedRide, date: '2027-01-11' };
    const { dispatch, posts, at } = setup({ rides: [sat, gravel, past] });
    at('2027-01-15T12:00:00Z');
    expect(await dispatch()).toEqual({ sent: 0, failed: 0 });
    expect(posts).toHaveLength(0);
  });

  it('does not announce late a ride whose send moment predates the settings', async () => {
    const { dispatch, posts, at } = setup({
      settings: [wedSettings({ updatedAt: '2027-01-12T17:30:00Z' })],
    });
    at('2027-01-12T18:00:00Z');
    expect(await dispatch()).toEqual({ sent: 0, failed: 0 });
    expect(posts).toHaveLength(0);
  });

  it('catches up a missed send moment while the ride is still to come', async () => {
    const { dispatch, posts, at } = setup();
    at('2027-01-13T08:00:00Z'); // the server was down the evening before
    expect(await dispatch()).toEqual({ sent: 1, failed: 0 });
    expect(posts).toHaveLength(1);
  });

  it('attaches the GPX files of the ride, short route first', async () => {
    const { dispatch, posts, at } = setup();
    at('2027-01-12T17:00:00Z');
    await dispatch();
    expect(posts[0]!.files).toEqual(['ACC_13012027_court.gpx', 'ACC_13012027_long.gpx']);
  });

  it('announces without a GPX file that is gone from the disk', async () => {
    const { dispatch, posts, at } = setup({ gone: [2] });
    at('2027-01-12T17:00:00Z');
    expect(await dispatch()).toEqual({ sent: 1, failed: 0 });
    expect(posts[0]!.files).toEqual(['ACC_13012027_court.gpx']);
  });

  it('falls back to the text alone when the app lacks the files scope', async () => {
    const { gateway, posts } = fakeGateway();
    const mem = memory([wedSettings()]);
    const warnings: string[] = [];
    const dispatch = createSlackDispatcher({
      gateway: {
        ...gateway,
        async postMessage(c, t, attachments = []) {
          if (attachments.length) throw new SlackMissingScopeError('files:write');
          return gateway.postMessage(c, t);
        },
      },
      settings: mem.settings,
      deliveries: mem.deliveries,
      rides: { list: () => [wedRide] },
      files: fakeFiles(),
      now: () => new Date('2027-01-12T17:00:00Z'),
      publicUrl: 'https://accmaps.test',
      privateOnly: false,
      log: { ...silentLog, warn: (_o, m) => void warnings.push(m) },
    });
    expect(await dispatch()).toEqual({ sent: 1, failed: 0 });
    expect(posts[0]!.files).toEqual([]);
    expect(warnings).toContain('Slack scope missing: announcement sent without the GPX files');
  });

  it('retries a failed post after 10 minutes, not every minute', async () => {
    const { gateway } = fakeGateway();
    let fail = true;
    const posts: string[] = [];
    const mem = memory([wedSettings()]);
    let instant = new Date('2027-01-12T17:00:00Z');
    const dispatch = createSlackDispatcher({
      gateway: {
        ...gateway,
        async postMessage(c) {
          if (fail) throw new SlackNotInChannelError();
          posts.push(c);
          return { ts: '1' };
        },
      },
      settings: mem.settings,
      deliveries: mem.deliveries,
      rides: { list: () => [wedRide] },
      files: fakeFiles(),
      now: () => instant,
      publicUrl: 'https://accmaps.test',
      privateOnly: false,
      log: silentLog,
    });
    expect(await dispatch()).toEqual({ sent: 0, failed: 1 });
    instant = new Date('2027-01-12T17:01:00Z');
    expect(await dispatch()).toEqual({ sent: 0, failed: 0 }); // backing off
    fail = false;
    instant = new Date('2027-01-12T17:11:00Z');
    expect(await dispatch()).toEqual({ sent: 1, failed: 0 });
    expect(posts).toEqual(['C1']);
  });
});

describe('Slack service', () => {
  const setup = (withGateway = true) => {
    const mem = memory();
    const { gateway, posts } = fakeGateway();
    const service = createSlackService({
      gateway: withGateway ? gateway : undefined,
      settings: mem.settings,
      rides: { list: () => [wedRide] },
      files: fakeFiles(),
      now: () => new Date('2027-01-05T10:00:00Z'),
      publicUrl: 'https://accmaps.test',
      privateOnly: false,
    });
    return { service, posts, mem };
  };

  it('lists twelve settings with the defaults until saved', () => {
    const list = setup().service.listSettings();
    expect(list).toHaveLength(12);
    expect(list.find((s) => s.discipline === 'road' && s.day === 'sun')).toMatchObject({
      channel: null,
      sendOffsetDays: 1,
      sendTime: '12:00',
      updatedAt: null,
    });
  });

  it('filters channels by name, with or without the #', async () => {
    const { service } = setup();
    expect((await service.channels('#TES')).map((c) => c.name)).toEqual(['test']);
    expect(await service.channels()).toHaveLength(2);
  });

  it('refuses an incomplete template and an unknown channel', async () => {
    const { service } = setup();
    const ok = { channelId: 'C1', sendOffsetDays: 1, sendTime: '18:00', template: TEMPLATE };
    await expect(
      service.saveSettings('road', 'wed', { ...ok, template: 'Salut {jour}' }),
    ).rejects.toThrow(/manque/);
    await expect(service.saveSettings('road', 'wed', { ...ok, channelId: 'C9' })).rejects.toThrow(
      /introuvable/,
    );
    await expect(
      service.saveSettings('road', 'wed', { ...ok, sendOffsetDays: 4 }),
    ).rejects.toThrow();
    await expect(
      service.saveSettings('road', 'wed', { ...ok, sendTime: '25:00' }),
    ).rejects.toThrow();
  });

  it('previews the next scheduled ride, or an example when none', () => {
    const { service } = setup();
    const body = {
      discipline: 'road',
      day: 'wed',
      template: TEMPLATE,
      sendOffsetDays: 1,
      sendTime: '18:00',
    } as const;
    expect(service.preview(body)).toMatchObject({
      example: false,
      rideDate: '2027-01-13',
      sendAt: '2027-01-12T18:00',
    });
    const empty = createSlackService({
      gateway: undefined,
      settings: memory().settings,
      rides: { list: () => [] },
      files: fakeFiles(),
      now: () => new Date('2027-01-05T10:00:00Z'),
      publicUrl: 'https://accmaps.test',
      privateOnly: false,
    });
    expect(empty.preview(body)).toMatchObject({ example: true, rideDate: '2027-01-06' });
  });

  it('sends the test to the typed channel, marked as a test', async () => {
    const { service, posts } = setup();
    const res = await service.sendTest({
      discipline: 'road',
      day: 'wed',
      channel: '#test',
      template: TEMPLATE,
    });
    expect(res.channel).toEqual({ id: 'C2', name: 'test' });
    expect(posts[0]!.channel).toBe('C2');
    expect(posts[0]!.text.startsWith('*[Test]*\n')).toBe(true);
    expect(posts[0]!.files).toEqual(['ACC_13012027_court.gpx', 'ACC_13012027_long.gpx']); // the next scheduled ride
    await expect(
      service.sendTest({ discipline: 'road', day: 'wed', channel: 'inconnu', template: TEMPLATE }),
    ).rejects.toThrow(/introuvable/);
  });

  it('reports Slack as not configured without a gateway', async () => {
    const { service } = setup(false);
    expect(await service.status()).toEqual({
      configured: false,
      workspace: null,
      privateChannelsOnly: false,
    });
    await expect(service.channels()).rejects.toThrow(/pas configuré/);
  });
});

describe('Slack endpoints', () => {
  const cleanups: (() => Promise<void>)[] = [];
  afterEach(async () => {
    await Promise.all(cleanups.splice(0).map((c) => c()));
  });

  async function appWith(gateway?: SlackGateway) {
    const t = await createTestApp('2027-01-05', { slack: gateway });
    cleanups.push(t.close);
    return t;
  }

  it('requires a session on every endpoint', async () => {
    const { app } = await appWith();
    const calls: [string, string][] = [
      ['GET', '/api/admin/slack/status'],
      ['GET', '/api/admin/slack/channels'],
      ['GET', '/api/admin/slack/settings'],
      ['PUT', '/api/admin/slack/settings/road/wed'],
      ['DELETE', '/api/admin/slack/settings/road/wed'],
      ['POST', '/api/admin/slack/preview'],
      ['POST', '/api/admin/slack/test'],
    ];
    for (const [method, url] of calls) {
      const res = await app.inject({ method: method as 'GET', url });
      expect(res.statusCode, `${method} ${url}`).toBe(401);
    }
  });

  it('answers 503 on Slack calls without a bot token, but still serves the settings', async () => {
    const { app } = await appWith();
    const call = authed(app, await login(app));
    expect((await call('/api/admin/slack/status')).json()).toEqual({
      configured: false,
      workspace: null,
      privateChannelsOnly: false,
    });
    const channels = await call('/api/admin/slack/channels');
    expect(channels.statusCode).toBe(503);
    expect(channels.json().code).toBe('slack_not_configured');
    expect((await call('/api/admin/slack/settings')).json().settings).toHaveLength(12);
  });

  it('searches channels, saves and clears settings, previews and sends a test', async () => {
    const { gateway, posts } = fakeGateway();
    const { app } = await appWith(gateway);
    const call = authed(app, await login(app));
    const json = { 'content-type': 'application/json' };

    expect((await call('/api/admin/slack/status')).json().workspace.url).toBe(
      'https://acc-bordeaux.slack.com',
    );
    expect((await call('/api/admin/slack/channels?q=merc')).json().channels).toEqual([CHANNELS[0]]);

    const body = { channelId: 'C1', sendOffsetDays: 2, sendTime: '19:30', template: TEMPLATE };
    const saved = await call({
      method: 'PUT',
      url: '/api/admin/slack/settings/road/wed',
      headers: json,
      payload: body,
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({
      channel: { id: 'C1', name: 'mercredi' },
      sendTime: '19:30',
    });

    const incomplete = await call({
      method: 'PUT',
      url: '/api/admin/slack/settings/road/wed',
      headers: json,
      payload: { ...body, template: 'Sortie {jour}' },
    });
    expect(incomplete.statusCode).toBe(422);
    expect(incomplete.json()).toMatchObject({ code: 'incomplete_template' });
    expect(incomplete.json().missing).toContain('{lien}');

    const unknown = await call({
      method: 'PUT',
      url: '/api/admin/slack/settings/road/wed',
      headers: json,
      payload: { ...body, channelId: 'C9' },
    });
    expect(unknown.statusCode).toBe(404);

    const listed = (await call('/api/admin/slack/settings')).json().settings;
    expect(
      listed.find(
        (s: { discipline: string; day: string }) => s.discipline === 'road' && s.day === 'wed',
      ),
    ).toMatchObject({
      channel: { id: 'C1' },
      sendOffsetDays: 2,
    });

    const preview = await call({
      method: 'POST',
      url: '/api/admin/slack/preview',
      headers: json,
      payload: {
        discipline: 'road',
        day: 'wed',
        template: TEMPLATE,
        sendOffsetDays: 1,
        sendTime: '18:00',
      },
    });
    expect(preview.json()).toMatchObject({
      example: true,
      rideDate: '2027-01-06',
      sendAt: '2027-01-05T18:00',
    });

    const test = await call({
      method: 'POST',
      url: '/api/admin/slack/test',
      headers: json,
      payload: { discipline: 'road', day: 'wed', channel: '#test', template: TEMPLATE },
    });
    expect(test.statusCode).toBe(200);
    expect(posts).toHaveLength(1);
    expect(posts[0]!.channel).toBe('C2');

    expect(
      (await call({ method: 'DELETE', url: '/api/admin/slack/settings/road/wed' })).statusCode,
    ).toBe(204);
    expect((await call('/api/admin/slack/settings')).json().settings[0].channel).toBeNull();
  });

  it('maps "app not in channel" to 409 and rejects bad input with 400', async () => {
    const { gateway } = fakeGateway();
    const { app } = await appWith({
      ...gateway,
      postMessage: async () => {
        throw new SlackNotInChannelError();
      },
    });
    const call = authed(app, await login(app));
    const json = { 'content-type': 'application/json' };
    const res = await call({
      method: 'POST',
      url: '/api/admin/slack/test',
      headers: json,
      payload: { discipline: 'road', day: 'wed', channel: 'test', template: TEMPLATE },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('not_in_channel');
    expect(
      (
        await call({
          method: 'PUT',
          url: '/api/admin/slack/settings/foo/wed',
          headers: json,
          payload: {},
        })
      ).statusCode,
    ).toBe(400);
  });
});

describe('Slack automatic sending on the real database', () => {
  it('saving the settings re-arms the upcoming rides of that day only', async () => {
    const { gateway } = fakeGateway();
    const t = await createTestApp('2027-01-05', { slack: gateway });
    const claim = t.db.prepare(
      "INSERT INTO slack_deliveries (discipline, date, channel_id, claimed_at) VALUES (?, ?, 'C1', 'x')",
    );
    claim.run('road', '2027-01-13'); // Wednesday
    claim.run('road', '2027-01-16'); // Saturday
    claim.run('gravel', '2027-01-13'); // another discipline
    const call = authed(t.app, await login(t.app));
    const res = await call({
      method: 'PUT',
      url: '/api/admin/slack/settings/road/wed',
      headers: { 'content-type': 'application/json' },
      payload: { channelId: 'C1', sendOffsetDays: 1, sendTime: '18:00', template: TEMPLATE },
    });
    expect(res.statusCode).toBe(200);
    const left = t.db
      .prepare('SELECT discipline, date FROM slack_deliveries ORDER BY discipline, date')
      .all();
    expect(left).toEqual([
      { discipline: 'gravel', date: '2027-01-13' },
      { discipline: 'road', date: '2027-01-16' },
    ]);
    await t.close();
  });

  it('announces a seeded group ride once, with a missing route left out', async () => {
    const { gateway, posts } = fakeGateway();
    const t = await createTestApp('2027-01-05', { slack: gateway });
    writeFileSync(join(t.dir, 'k.gpx'), '<gpx>contenu</gpx>');
    t.db
      .prepare(
        `INSERT INTO routes (id, name, discipline, slots, file_name, file_key, file_sha256, file_size,
           distance_m, elevation_gain_m, relief, outbound_direction, is_loop, point_count, track, thumb, profile)
         VALUES (1, 'Parcours 006', 'road', '[]', '08112026_route_45km_241d.gpx', 'k.gpx', 'sha', 1, 45300, 241, 'hilly', 'N', 1, 2, '[]', '[]', '[]')`,
      )
      .run();
    t.db
      .prepare(
        "INSERT INTO group_rides (id, discipline, date, day) VALUES (1, 'road', '2027-01-13', 'wed')",
      )
      .run();
    t.db
      .prepare(
        "INSERT INTO group_ride_routes (group_ride_id, slot, route_id) VALUES (1, 'wed_short', 1)",
      )
      .run();
    t.db
      .prepare(
        "INSERT INTO slack_settings VALUES ('road', 'wed', 'C1', 'mercredi', 1, '18:00', ?, '2027-01-01T00:00:00Z')",
      )
      .run(TEMPLATE);
    const dispatch = buildSlackDispatch(t.config, t.db, silentLog, {
      gateway,
      now: () => new Date('2027-01-12T17:00:00Z'),
    })!;
    expect(await dispatch()).toEqual({ sent: 1, failed: 0 });
    expect(await dispatch()).toEqual({ sent: 0, failed: 0 });
    expect(posts[0]!.text).toContain('Courte : Parcours 006 · 45,3 km · 241 m D+');
    expect(posts[0]!.text).not.toContain('Longue');
    expect(posts[0]!.files).toEqual(['ACC_13012027_court.gpx']);
    const row = t.db.prepare('SELECT message_ts FROM slack_deliveries').get() as {
      message_ts: string;
    };
    expect(row.message_ts).toBe('1.0');
    await t.close();
  });
});

describe('Slack outside production: private channels only', () => {
  const json = { 'content-type': 'application/json' };
  // CHANNELS: C1 "mercredi" is public, C2 "test" is private

  it('hides public channels and refuses to save or test one', async () => {
    const { gateway, posts } = fakeGateway();
    const t = await createTestApp('2027-01-05', { slack: gateway, privateOnly: true });
    const call = authed(t.app, await login(t.app));

    expect((await call('/api/admin/slack/status')).json().privateChannelsOnly).toBe(true);
    expect(
      (await call('/api/admin/slack/channels'))
        .json()
        .channels.map((c: { name: string }) => c.name),
    ).toEqual(['test']);

    const save = (channelId: string) =>
      call({
        method: 'PUT',
        url: '/api/admin/slack/settings/road/wed',
        headers: json,
        payload: { channelId, sendOffsetDays: 1, sendTime: '18:00', template: TEMPLATE },
      });
    const refused = await save('C1');
    expect(refused.statusCode).toBe(403);
    expect(refused.json().code).toBe('public_channel_forbidden');
    expect((await save('C2')).statusCode).toBe(200);

    const test = (channel: string) =>
      call({
        method: 'POST',
        url: '/api/admin/slack/test',
        headers: json,
        payload: { discipline: 'road', day: 'wed', channel, template: TEMPLATE },
      });
    expect((await test('mercredi')).statusCode).toBe(403);
    expect(posts).toHaveLength(0);
    expect((await test('test')).statusCode).toBe(200);
    expect(posts).toHaveLength(1);
    await t.close();
  });

  it('never announces in a public channel configured earlier, and keeps trying the private ones', async () => {
    const { gateway, posts } = fakeGateway();
    const errors: string[] = [];
    const mem = memory([
      wedSettings({ channelId: 'C1' }), // public
      wedSettings({ day: 'sat', channelId: 'C2', channelName: 'test' }), // private
    ]);
    const satRide: GroupRide = { ...wedRide, date: '2027-01-16', day: 'sat' };
    const dispatch = createSlackDispatcher({
      gateway,
      settings: mem.settings,
      deliveries: mem.deliveries,
      rides: { list: () => [wedRide, satRide] },
      files: fakeFiles(),
      now: () => new Date('2027-01-15T17:00:00Z'), // after both send moments
      publicUrl: 'https://accmaps.test',
      privateOnly: true,
      log: { ...silentLog, error: (_o, m) => void errors.push(m) },
    });
    // The Wednesday ride goes to a public channel: refused. The Saturday one goes to a private channel: sent.
    expect(await dispatch()).toEqual({ sent: 1, failed: 1 });
    expect(posts.map((p) => p.channel)).toEqual(['C2']);

    // Same, with the public channel on a ride that is due
    const dueWed: GroupRide = { ...wedRide, date: '2027-01-17', day: 'wed' };
    const blocked = createSlackDispatcher({
      gateway,
      settings: memory([wedSettings({ channelId: 'C1' })]).settings,
      deliveries: memory().deliveries,
      rides: { list: () => [dueWed] },
      files: fakeFiles(),
      now: () => new Date('2027-01-16T17:00:00Z'),
      publicUrl: 'https://accmaps.test',
      privateOnly: true,
      log: { ...silentLog, error: (_o, m) => void errors.push(m) },
    });
    expect(await blocked()).toEqual({ sent: 0, failed: 1 });
    expect(posts).toHaveLength(1);
    expect(errors).toContain('Slack announcement failed');
  });
});
