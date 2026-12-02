import type { Config } from '../config.js';
import type { Db } from '../db.js';
import { createAuth } from './auth.js';

export const SUPERADMIN_ROLE = 'superadmin';

/**
 * Crée le compte super admin décrit par SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD s'il n'existe pas.
 * Idempotent : un compte existant (même e-mail) n'est jamais modifié, ni son mot de passe ni son rôle,
 * pour qu'un redémarrage ne puisse ni écraser un changement ni promouvoir un compte ordinaire.
 */
export async function ensureSuperAdmin(
  config: Config,
  db: Db,
): Promise<'created' | 'exists' | 'disabled'> {
  const { SUPERADMIN_EMAIL: email, SUPERADMIN_PASSWORD: password, SUPERADMIN_NAME: name } = config;
  if (!email || !password) return 'disabled';

  const existing = db.prepare('select 1 from "user" where email = ?').get(email.toLowerCase());
  if (existing) return 'exists';

  await createAuth(config, db, { allowSignUp: true, role: SUPERADMIN_ROLE }).api.signUpEmail({
    body: { email, name, password },
  });
  return 'created';
}
