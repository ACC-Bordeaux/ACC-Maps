import { betterAuth } from 'better-auth';
import type { Config } from '../config.js';
import type { Db } from '../db.js';

/**
 * Mapper authentication (Better Auth, email + password, cookie sessions).
 * No public sign-up: accounts are created by an administrator (`npm run user:create`) or from
 * SUPERADMIN_* at startup, which pass `allowSignUp`.
 */
export type Auth = ReturnType<typeof betterAuth>;

export function createAuth(
  config: Config,
  db: Db,
  /** Administration scripts only: `allowSignUp` opens account creation, `role` sets the created role. */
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
    // 'mapper' by default; only API startup creates a 'superadmin' (input: false = never supplied by a client)
    user: { additionalFields: { role: { type: 'string', defaultValue: 'mapper', input: false } } },
    databaseHooks: opts.role
      ? { user: { create: { before: async (user) => ({ data: { ...user, role: opts.role } }) } } }
      : undefined,
    session: { expiresIn: 60 * 60 * 24 * 7 }, // 7 days
  });
  // Widened type: the precise one references better-sqlite3, which tsc cannot name in .d.ts files
  return auth as unknown as Auth;
}
