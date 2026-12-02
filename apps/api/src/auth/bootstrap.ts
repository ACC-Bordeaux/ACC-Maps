import type { Config } from '../config.js';
import type { Db } from '../db.js';
import { createAuth } from './auth.js';

export const SUPERADMIN_ROLE = 'superadmin';
export const DEFAULT_ROLE = 'mappeur';

type Outcome = 'created' | 'exists' | 'disabled';

/**
 * Crée un compte s'il n'existe pas (même e-mail, sans tenir compte de la casse).
 * Idempotent et prudent : un compte existant n'est jamais modifié, ni son mot de passe ni son rôle,
 * pour qu'un redémarrage ne puisse ni écraser un changement ni promouvoir un compte ordinaire.
 */
async function ensureAccount(
  config: Config,
  db: Db,
  account: { email?: string; password?: string; name: string; role: string },
): Promise<Outcome> {
  const { email, password, name, role } = account;
  if (!email || !password) return 'disabled';

  const existing = db.prepare('select 1 from "user" where email = ?').get(email.toLowerCase());
  if (existing) return 'exists';

  await createAuth(config, db, { allowSignUp: true, role }).api.signUpEmail({
    body: { email, name, password },
  });
  return 'created';
}

/** Super admin d'un environnement (SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD, depuis le .env de l'hôte). */
export const ensureSuperAdmin = (config: Config, db: Db) =>
  ensureAccount(config, db, {
    email: config.SUPERADMIN_EMAIL,
    password: config.SUPERADMIN_PASSWORD,
    name: config.SUPERADMIN_NAME,
    role: SUPERADMIN_ROLE,
  });

/**
 * Compte de développement local (DEV_USER_EMAIL / DEV_USER_PASSWORD, valeurs par défaut dans .env.example).
 * La configuration refuse déjà ces variables hors localhost ; aucune valeur par défaut ici.
 */
export const ensureDevUser = (config: Config, db: Db) =>
  ensureAccount(config, db, {
    email: config.DEV_USER_EMAIL,
    password: config.DEV_USER_PASSWORD,
    name: 'Dev',
    role: DEFAULT_ROLE,
  });
