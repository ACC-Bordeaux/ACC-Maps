import { loadConfig } from './config.js';
import { APP_MIGRATIONS_DIR, AUTH_MIGRATIONS_DIR, migrate, openDb } from './db.js';
import { buildApp } from './app.js';
import { ensureSuperAdmin } from './auth/bootstrap.js';

const config = loadConfig();
// Deux bases : l'application (parcours) et l'authentification (comptes, sessions), chacune avec ses migrations
const db = openDb(config.DATABASE_PATH);
const authDb = openDb(config.AUTH_DATABASE_PATH);
const applied = [
  ...migrate(db, APP_MIGRATIONS_DIR).map((m) => `app/${m}`),
  ...migrate(authDb, AUTH_MIGRATIONS_DIR).map((m) => `auth/${m}`),
];

const app = await buildApp(config, db, authDb);
if (applied.length) app.log.info({ applied }, 'migrations appliquées');

// Un échec ici (ex. base illisible) arrête le démarrage : mieux qu'une appli sans accès admin
const superAdmin = await ensureSuperAdmin(config, authDb);
if (superAdmin === 'created') app.log.info({ email: config.SUPERADMIN_EMAIL }, 'super admin créé');

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'arrêt');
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
