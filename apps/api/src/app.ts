import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ClubInfo, HealthResponse, IsoDate } from '@accmaps/shared';
import type { Config } from './config.js';
import type { Db } from './db.js';
import { createRouteService } from './routes/application/route-service.js';
import { FsGpxStorage } from './routes/infrastructure/fs-gpx-storage.js';
import { SqliteRouteRepository } from './routes/infrastructure/sqlite-route-repository.js';
import { createAuth } from './auth/auth.js';
import type { MapperDirectory } from './auth/mappers.js';
import { SlackMappersDirectory } from './slack/infrastructure/slack-mappers-directory.js';
import { authRoutes, createSessionGuard } from './auth/http.js';
import { publicGroupRideEndpoints } from './public-group-rides/http/endpoints.js';
import { createAnnouncementInfo } from './slack/application/announcement-info.js';
import { publicRouteEndpoints } from './public-routes/http/endpoints.js';
import { routeEndpoints } from './routes/http/endpoints.js';
import { createGpxCheck } from './group-rides/application/gpx-integrity.js';
import { createGroupRideService } from './group-rides/application/group-ride-service.js';
import { SqliteGroupRideRepository } from './group-rides/infrastructure/sqlite-group-ride-repository.js';
import { createSlackService } from './slack/application/slack-service.js';
import { createSlackDispatcher } from './slack/application/slack-dispatcher.js';
import type { SlackGateway } from './slack/application/ports.js';
import { SlackWebGateway } from './slack/infrastructure/slack-web-gateway.js';
import {
  SqliteSlackDeliveryLog,
  SqliteSlackSettingsRepository,
} from './slack/infrastructure/sqlite-slack-repository.js';
import { SqliteRouteGpxFiles } from './slack/infrastructure/route-gpx-files.js';
import { slackEndpoints } from './slack/http/endpoints.js';
import { groupRideEndpoints } from './group-rides/http/endpoints.js';

/** Today's date (`YYYY-MM-DD`) in the club's time zone, whatever the server's. */
const clubToday = (): IsoDate =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(new Date());

/** The route library service, wired to the real database and disk. */
export const buildRouteService = (config: Config, db: Db) =>
  createRouteService({
    repo: new SqliteRouteRepository(db),
    storage: new FsGpxStorage(config.GPX_DIR),
  });

/** The GPX files check, wired to the real database and disk (scheduled by `server.ts`, not by `buildApp`). */
export function buildGpxCheck(
  config: Config,
  db: Db,
  log: Parameters<typeof createGpxCheck>[0]['log'],
  today: () => IsoDate = clubToday,
) {
  return createGpxCheck({
    repo: new SqliteGroupRideRepository(db),
    files: new FsGpxStorage(config.GPX_DIR),
    today,
    log,
  });
}

/** The Slack gateway of the configured bot token, undefined when there is none (integration off). */
export const slackGatewayFor = (config: Config): SlackGateway | undefined =>
  config.SLACK_BOT_TOKEN ? new SlackWebGateway(config.SLACK_BOT_TOKEN) : undefined;

/** The automatic Slack announcements, wired to the real database (scheduled by `server.ts`). */
export function buildSlackDispatch(
  config: Config,
  db: Db,
  log: Parameters<typeof createSlackDispatcher>[0]['log'],
  opts: { gateway?: SlackGateway; now?: () => Date } = {},
) {
  const gateway = opts.gateway ?? slackGatewayFor(config);
  if (!gateway) return undefined;
  return createSlackDispatcher({
    gateway,
    settings: new SqliteSlackSettingsRepository(db),
    deliveries: new SqliteSlackDeliveryLog(db),
    rides: new SqliteGroupRideRepository(db),
    files: new SqliteRouteGpxFiles(db, new FsGpxStorage(config.GPX_DIR)),
    now: opts.now ?? (() => new Date()),
    publicUrl: config.BETTER_AUTH_URL,
    privateOnly: !config.SLACK_ALLOW_PUBLIC_CHANNELS,
    log,
  });
}

export const VERSION = process.env.APP_VERSION ?? 'dev';

/** `db`: application database (routes). `authDb`: authentication database, separate. */
export async function buildApp(
  config: Config,
  db: Db,
  authDb: Db,
  opts: {
    today?: () => IsoDate;
    now?: () => Date;
    slack?: SlackGateway;
    mappers?: MapperDirectory;
  } = {},
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: config.NODE_ENV === 'test' ? false : { level: config.LOG_LEVEL },
    // Behind Nginx Proxy Manager: trust X-Forwarded-*
    trustProxy: true,
  });

  app.get('/api/health', async (_req, reply): Promise<HealthResponse> => {
    let dbStatus: HealthResponse['db'] = 'ok';
    try {
      db.prepare('SELECT 1').get();
      authDb.prepare('SELECT 1').get();
    } catch {
      dbStatus = 'error';
    }
    const status = dbStatus === 'ok' ? 'ok' : 'degraded';
    if (status !== 'ok') reply.code(503);
    return { status, version: VERSION, db: dbStatus };
  });

  // Before sign-in: what the member sign-in page displays (nothing secret)
  app.get('/api/club', async (): Promise<ClubInfo> => ({
    slackLoginEnabled: !!(
      config.SLACK_CLIENT_ID &&
      config.SLACK_CLIENT_SECRET &&
      config.SLACK_TEAM_ID
    ),
    slackDomain: config.SLACK_WORKSPACE_DOMAIN ?? null,
    websiteUrl: config.CLUB_WEBSITE_URL,
  }));

  // Composition root: the only place that knows the concrete implementations
  const routes = buildRouteService(config, db);
  // Members of the mappers' private Slack channel get admin access when they sign in with Slack
  const mappers =
    opts.mappers ??
    (config.SLACK_BOT_TOKEN && config.SLACK_CLIENT_ID && config.SLACK_MAPPERS_CHANNEL !== 'off'
      ? new SlackMappersDirectory(config.SLACK_BOT_TOKEN, config.SLACK_MAPPERS_CHANNEL)
      : undefined);
  const auth = createAuth(config, authDb, { mappers, log: app.log });
  await app.register(authRoutes, { auth });
  // Admin endpoints: admin team only. Member endpoints: any signed-in member (Slack) or admin.
  const guard = createSessionGuard(auth, config, { staffOnly: true });
  const memberGuard = createSessionGuard(auth, config);
  await app.register(routeEndpoints, { service: routes, guard });
  // Member read-only API (`/api/public/*`): any signed-in member or admin
  await app.register(publicRouteEndpoints, {
    service: routes,
    access: memberGuard,
    baseUrl: config.BETTER_AUTH_URL,
    limits: { default: config.PUBLIC_API_RATE_LIMIT, gpx: config.PUBLIC_API_GPX_RATE_LIMIT },
  });
  const groupRides = createGroupRideService({
    repo: new SqliteGroupRideRepository(db),
    today: opts.today ?? clubToday,
  });
  await app.register(groupRideEndpoints, { service: groupRides, guard });
  await app.register(publicGroupRideEndpoints, {
    groupRides,
    routes,
    announcementOf: createAnnouncementInfo({
      settings: new SqliteSlackSettingsRepository(db),
      deliveries: new SqliteSlackDeliveryLog(db),
    }),
    access: memberGuard,
    baseUrl: config.BETTER_AUTH_URL,
    gpxRateLimit: config.PUBLIC_API_GPX_RATE_LIMIT,
    today: opts.today ?? clubToday,
  });

  await app.register(slackEndpoints, {
    service: createSlackService({
      gateway: opts.slack ?? slackGatewayFor(config),
      settings: new SqliteSlackSettingsRepository(db),
      rides: new SqliteGroupRideRepository(db),
      files: new SqliteRouteGpxFiles(db, new FsGpxStorage(config.GPX_DIR)),
      now: opts.now ?? (() => new Date()),
      publicUrl: config.BETTER_AUTH_URL,
      privateOnly: !config.SLACK_ALLOW_PUBLIC_CHANNELS,
    }),
    guard,
  });

  const webDist = config.WEB_DIST ? resolve(config.WEB_DIST) : undefined;
  if (webDist && existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist });
    // SPA fallback: any non-API path returns index.html
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Not found' });
      return reply.sendFile('index.html');
    });
  }

  return app;
}
