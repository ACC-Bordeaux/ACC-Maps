import { loadConfig } from './config.js';
import { APP_MIGRATIONS_DIR, AUTH_MIGRATIONS_DIR, migrate, openDb } from './db.js';
import { buildApp } from './app.js';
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

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'shutting down');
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
