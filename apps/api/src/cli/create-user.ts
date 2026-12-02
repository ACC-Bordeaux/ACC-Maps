import { randomBytes } from 'node:crypto';
import { createAuth } from '../auth/auth.js';
import { loadConfig } from '../config.js';
import { AUTH_MIGRATIONS_DIR, migrate, openDb } from '../db.js';

/**
 * Crée un compte mappeur : `create-user <email> <nom>`.
 * Le mot de passe vient de la variable USER_PASSWORD (≥ 12 caractères) ; sinon il est généré et affiché une fois.
 * En production : docker exec -it accmaps node apps/api/dist/cli/create-user.js <email> <nom>
 */
const [email, ...nameParts] = process.argv.slice(2);
const name = nameParts.join(' ').trim();
if (!email || !name) {
  console.error(
    'Usage : create-user <email> <nom>   (mot de passe via USER_PASSWORD, sinon généré)',
  );
  process.exit(1);
}

const config = loadConfig();
const db = openDb(config.AUTH_DATABASE_PATH);
migrate(db, AUTH_MIGRATIONS_DIR);

const generated = !process.env.USER_PASSWORD;
const password = process.env.USER_PASSWORD ?? randomBytes(15).toString('base64url');

try {
  await createAuth(config, db, { allowSignUp: true }).api.signUpEmail({
    body: { email, name, password },
  });
  console.log(`Compte créé : ${email}`);
  if (generated) console.log(`Mot de passe (à communiquer, affiché une seule fois) : ${password}`);
} catch (err) {
  console.error(`Échec : ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
} finally {
  db.close();
}
