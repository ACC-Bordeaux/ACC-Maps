import { betterAuth } from 'better-auth';
import type { Config } from '../config.js';
import type { Db } from '../db.js';

/**
 * Authentification des mappeurs (Better Auth, e-mail + mot de passe, sessions en cookie).
 * Pas d'inscription publique : les comptes sont créés par un administrateur (`npm run user:create`),
 * qui passe `allowSignUp`.
 */
export type Auth = ReturnType<typeof betterAuth>;

export function createAuth(
  config: Config,
  db: Db,
  /** Réservé aux scripts d'administration : `allowSignUp` ouvre la création de compte, `role` fixe le rôle créé. */
  opts: { allowSignUp?: boolean; role?: string } = {},
): Auth {
  const auth = betterAuth({
    database: db,
    secret: config.BETTER_AUTH_SECRET,
    baseURL: config.BETTER_AUTH_URL,
    trustedOrigins: config.TRUSTED_ORIGINS,
    emailAndPassword: {
      enabled: true,
      disableSignUp: !opts.allowSignUp,
      minPasswordLength: 12,
    },
    // 'mappeur' par défaut ; seul le démarrage de l'API crée un 'superadmin' (input: false = jamais fourni par un client)
    user: { additionalFields: { role: { type: 'string', defaultValue: 'mappeur', input: false } } },
    databaseHooks: opts.role
      ? { user: { create: { before: async (user) => ({ data: { ...user, role: opts.role } }) } } }
      : undefined,
    session: { expiresIn: 60 * 60 * 24 * 7 }, // 7 jours
  });
  // Type élargi : le type précis référence better-sqlite3, que tsc ne peut pas nommer dans les .d.ts
  return auth as unknown as Auth;
}
