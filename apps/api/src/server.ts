import { loadConfig } from './config.js';
import { APP_MIGRATIONS_DIR, AUTH_MIGRATIONS_DIR, migrate, openDb } from './db.js';
import { buildApp, buildGpxCheck, buildRouteService, buildSlackDispatch } from './app.js';
import { scheduleGpxCheck } from './group-rides/infrastructure/gpx-check-job.js';
import { scheduleSlackDispatch } from './slack/infrastructure/slack-send-job.js';
import { ensureSuperAdmin } from './auth/bootstrap.js';

const config = loadConfig();
// Two databases: the application (routes) and authentication (accounts, sessions), each with its own migrations
const db = openDb(config.DATABASE_PATH);
const authDb = openDb(config.AUTH_DATABASE_PATH);
const applied = [
  ...migrate(db, APP_MIGRATIONS_DIR).map((m) => `app/${m}`),
  ...migrate(authDb, AUTH_MIGRATIONS_DIR).map((m) => `auth/${m}`),
];

const app = await buildApp(config, db, authDb);
if (applied.length) app.log.info({ applied }, 'migrations applied');

// A failure here (e.g. unreadable database) stops startup: better than an app nobody can sign in to
const superAdmin = await ensureSuperAdmin(config, authDb);
if (superAdmin === 'created')
  app.log.info({ email: config.SUPERADMIN_EMAIL }, 'super admin created');

// Routes imported before slopes and climbs existed get them from their GPX file (once, then nothing to do)
const terrainFilled = await buildRouteService(config, db).backfillTerrain();
if (terrainFilled) app.log.info({ routes: terrainFilled }, 'slopes and climbs computed');

// Safeguard: a route scheduled for a coming group ride must still have its GPX file
const stopGpxCheck =
  config.GPX_CHECK_CRON === 'off'
    ? () => undefined
    : scheduleGpxCheck({
        expression: config.GPX_CHECK_CRON,
        check: buildGpxCheck(config, db, app.log),
        log: app.log,
      });

// Automatic Slack announcements (only with a bot token)
const dispatchSlack = buildSlackDispatch(config, db, app.log);
const stopSlackDispatch =
  !dispatchSlack || config.SLACK_SEND_CRON === 'off'
    ? () => undefined
    : scheduleSlackDispatch({
        expression: config.SLACK_SEND_CRON,
        dispatch: dispatchSlack,
        log: app.log,
      });
if (!config.SLACK_BOT_TOKEN) app.log.info('SLACK_BOT_TOKEN not set: Slack integration off');
else if (config.SLACK_SEND_CRON === 'off')
  app.log.info('Slack announcements disabled (SLACK_SEND_CRON=off)');
else
  app.log.info(
    { cron: config.SLACK_SEND_CRON, privateChannelsOnly: !config.SLACK_ALLOW_PUBLIC_CHANNELS },
    'Slack announcements scheduled',
  );

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'shutting down');
  stopGpxCheck();
  stopSlackDispatch();
  await app.close();
  db.close();
  authDb.close();
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

try {
  await app.listen({ port: config.PORT, host: config.HOST });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
