import { betterAuth } from 'better-auth';
import { fetchClubMember } from './slack-profile.js';
import type { UserRole } from '@accmaps/shared';
import type { Config } from '../config.js';
import type { Db } from '../db.js';

/**
 * Authentication (Better Auth, cookie sessions), two ways in:
 * - members: "Sign in with Slack", only for the club's workspace; the account is created on the first
 *   sign-in with the `member` role (no admin access);
 * - the admin team: email + password. No public sign-up: these accounts are created by an administrator
 *   (`npm run user:create`, role `mapper`) or from SUPERADMIN_* at startup, which pass `allowSignUp` and `role`.
 */
export type Auth = ReturnType<typeof betterAuth>;

export function createAuth(
  config: Config,
  db: Db,
  /** Administration scripts only: `allowSignUp` opens account creation, `role` sets the created role. */
  opts: { allowSignUp?: boolean; role?: UserRole } = {},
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
    socialProviders: slackLogin(config),
    // 'member' by default (Slack sign-in). Administration scripts pass the role they create ('mapper', or
    // 'superadmin' at startup). input: false = never supplied by a client.
    user: { additionalFields: { role: { type: 'string', defaultValue: 'member', input: false } } },
    databaseHooks: opts.role
      ? { user: { create: { before: async (user) => ({ data: { ...user, role: opts.role } }) } } }
      : undefined,
    // Long sessions: members open the app from Slack on their phone
    session: { expiresIn: 60 * 60 * 24 * 30 }, // 30 days
  });
  // Widened type: the precise one references better-sqlite3, which tsc cannot name in .d.ts files
  return auth as unknown as Auth;
}

/** Slack provider when the club's Slack app is configured, else none (members cannot sign in). */
function slackLogin(config: Config) {
  const {
    SLACK_CLIENT_ID: clientId,
    SLACK_CLIENT_SECRET: clientSecret,
    SLACK_TEAM_ID: teamId,
  } = config;
  if (!clientId || !clientSecret || !teamId) return undefined;
  return {
    slack: {
      clientId,
      clientSecret,
      // Name and photo follow Slack: refreshed at each sign-in, so a new profile picture shows up in the app
      overrideUserInfoOnSignIn: true,
      async getUserInfo(token: { accessToken?: string }) {
        const member = token.accessToken ? await fetchClubMember(token.accessToken, teamId) : null;
        if (!member) return null;
        return {
          user: {
            name: member.name,
            email: member.email,
            emailVerified: member.profile.email_verified ?? false,
            image: member.image,
          },
          // The whole Slack profile (it carries the user id Better Auth links the account to)
          data: member.profile as never,
        };
      },
    },
  };
}
