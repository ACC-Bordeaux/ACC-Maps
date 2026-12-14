import { randomBytes } from 'node:crypto';
import { createAuth } from '../auth/auth.js';
import { loadConfig } from '../config.js';
import { AUTH_MIGRATIONS_DIR, migrate, openDb } from '../db.js';

/**
 * Creates a mapper account: `create-user <email> <name>`.
 * The password comes from the USER_PASSWORD variable (≥ 12 characters); otherwise it is generated and shown once.
 * In production: docker exec -it accmaps node apps/api/dist/cli/create-user.js <email> <name>
 */
const [email, ...nameParts] = process.argv.slice(2);
const name = nameParts.join(' ').trim();
if (!email || !name) {
  console.error(
    'Usage: create-user <email> <name>   (password via USER_PASSWORD, otherwise generated)',
  );
  process.exit(1);
}

const config = loadConfig();
const db = openDb(config.AUTH_DATABASE_PATH);
migrate(db, AUTH_MIGRATIONS_DIR);

const generated = !process.env.USER_PASSWORD;
const password = process.env.USER_PASSWORD ?? randomBytes(15).toString('base64url');

try {
  await createAuth(config, db, { allowSignUp: true, role: 'mapper' }).api.signUpEmail({
    body: { email, name, password },
  });
  console.log(`Account created: ${email}`);
  if (generated) console.log(`Password (hand it over, shown only once): ${password}`);
} catch (err) {
  console.error(`Failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
} finally {
  db.close();
}
