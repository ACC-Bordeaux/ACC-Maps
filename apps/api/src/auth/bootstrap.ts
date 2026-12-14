import type { Config } from '../config.js';
import type { Db } from '../db.js';
import { createAuth } from './auth.js';

export const SUPERADMIN_ROLE = 'superadmin' as const;

/**
 * Creates the super admin described by SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD if missing, in the AUTH
 * database (not versioned). Idempotent and cautious: an existing account (same email, case ignored) is never
 * modified, neither its password nor its role, so a restart can neither overwrite a change nor promote an
 * ordinary account.
 */
export async function ensureSuperAdmin(
  config: Config,
  authDb: Db,
): Promise<'created' | 'exists' | 'disabled'> {
  const { SUPERADMIN_EMAIL: email, SUPERADMIN_PASSWORD: password, SUPERADMIN_NAME: name } = config;
  if (!email || !password) return 'disabled';

  const existing = authDb.prepare('select 1 from "user" where email = ?').get(email.toLowerCase());
  if (existing) return 'exists';

  await createAuth(config, authDb, { allowSignUp: true, role: SUPERADMIN_ROLE }).api.signUpEmail({
    body: { email, name, password },
  });
  return 'created';
}
