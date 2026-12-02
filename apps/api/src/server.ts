import { loadConfig } from './config.js';
import { migrate, openDb } from './db.js';
import { buildApp } from './app.js';
import { ensureDevUser, ensureSuperAdmin } from './auth/bootstrap.js';

const config = loadConfig();
const db = openDb(config.DATABASE_PATH);
const applied = migrate(db);

const app = await buildApp(config, db);
if (applied.length) app.log.info({ applied }, 'migrations appliquées');

// Un échec ici (ex. base illisible) arrête le démarrage : mieux qu'une appli sans accès admin
const superAdmin = await ensureSuperAdmin(config, db);
if (superAdmin === 'created') app.log.info({ email: config.SUPERADMIN_EMAIL }, 'super admin créé');
if ((await ensureDevUser(config, db)) === 'created') {
  app.log.warn({ email: config.DEV_USER_EMAIL }, 'compte de développement créé (local uniquement)');
}

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'arrêt');
  await app.close();
  db.close();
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
