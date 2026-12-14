import { dirname, join } from 'node:path';
import cron from 'node-cron';
import { z } from 'zod';

/** Fallback values outside production only: never used in production (the configuration is rejected there). */
const DEV_AUTH_SECRET = 'dev-only-insecure-secret-do-not-use-in-production';
const DEV_AUTH_URL = 'http://localhost:3000';

/** An empty variable (`FOO=` or `${FOO:-}` in a compose file) counts as absent. */
const optional = <T extends z.ZodType>(s: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), s.optional());

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    HOST: z.string().default('0.0.0.0'),
    /** Application database (routes). */
    DATABASE_PATH: z.string().min(1).default('./data/accmaps.db'),
    /** Authentication database (accounts, sessions): separate, never versioned. Default: auth.db next to DATABASE_PATH. */
    AUTH_DATABASE_PATH: optional(z.string().min(1)),
    GPX_DIR: z.string().min(1).default('./data/gpx'),
    WEB_DIST: z.string().optional(),
    /** Session signing secret (≥ 32 characters). Required in production. */
    BETTER_AUTH_SECRET: optional(z.string().min(32, 'at least 32 characters')),
    /** Public URL of the app, used to validate request origins. Required in production. */
    BETTER_AUTH_URL: optional(z.url()),
    /** Origins allowed in addition to BETTER_AUTH_URL, comma-separated (Vite front end in dev). */
    TRUSTED_ORIGINS: z
      .string()
      .default('http://localhost:5173')
      .transform((v) =>
        v
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean),
      ),
    /** Super admin created at startup if missing: email and password go together. */
    SUPERADMIN_EMAIL: optional(z.email()),
    SUPERADMIN_PASSWORD: optional(z.string().min(12, 'at least 12 characters')),
    SUPERADMIN_NAME: z.string().trim().min(1).default('Super admin'),
    /**
     * "Sign in with Slack" for the members (Slack app of the club, OpenID Connect). The three go together;
     * absent = members cannot sign in (the admin email + password sign-in keeps working). Secrets: host `.env` only.
     * `SLACK_TEAM_ID` is the id of the club's workspace (`T0123ABCD`): anyone from another workspace is refused.
     */
    SLACK_CLIENT_ID: optional(z.string().min(1)),
    SLACK_CLIENT_SECRET: optional(z.string().min(1)),
    /** Address of the club's Slack workspace, only to tell members where the sign-in applies (e.g. `acc-bordeaux.slack.com`). */
    SLACK_WORKSPACE_DOMAIN: optional(
      z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i, 'must be a host name'),
    ),
    /** The club's website, linked from the sign-in page. */
    CLUB_WEBSITE_URL: z.url().default('https://acc-bordeaux.fr/'),
    SLACK_TEAM_ID: optional(z.string().regex(/^T[A-Z0-9]+$/, 'must be a Slack team id (T…)')),
    /**
     * When the check of the upcoming planning's GPX files runs (cron expression, Europe/Paris).
     * `off` disables it. Default: every 10 minutes.
     */
    GPX_CHECK_CRON: optional(
      z.string().refine((v) => v === 'off' || cron.validate(v), 'not a valid cron expression'),
    ),
    /**
     * Slack bot token (`xoxb-…`, scopes `channels:read` and `chat:write`). Absent = Slack integration
     * off: its endpoints answer 503 and nothing is sent. A secret: host `.env` only.
     */
    SLACK_BOT_TOKEN: optional(z.string().regex(/^xoxb-/, 'must be a bot token (xoxb-…)')),
    /**
     * When the automatic Slack announcements are checked (cron expression, Europe/Paris). The send
     * moment itself is set per discipline and day by the admins. `off` disables it. Default: every minute.
     */
    SLACK_SEND_CRON: optional(
      z.string().refine((v) => v === 'off' || cron.validate(v), 'not a valid cron expression'),
    ),
    /**
     * Name of the private Slack channel of the mappers (default `mappeurs`): whoever signs in with Slack and
     * is in it gets admin access, the others stay members. `off` turns it off. Needs `SLACK_BOT_TOKEN` (scope
     * `groups:read`, app invited to the channel) and the Slack sign-in variables.
     */
    SLACK_MAPPERS_CHANNEL: optional(
      z.string().regex(/^(#?[a-z0-9_-]{1,80}|off)$/, 'a channel name (lowercase), or off'),
    ),
    /**
     * Allows public Slack channels. Leave unset everywhere but production (localhost, chaussette): the
     * announcements are then restricted to private channels, so a test cannot spam a public channel.
     * NODE_ENV cannot tell: the Docker image runs with NODE_ENV=production on chaussette too.
     */
    SLACK_ALLOW_PUBLIC_CHANNELS: optional(z.enum(['true', 'false'])),
    /** Public API rate limit: requests per minute and per client IP (list and detail). */
    PUBLIC_API_RATE_LIMIT: z.coerce.number().int().min(1).default(60),
    /** Same, for GPX downloads (heavier, so stricter). */
    PUBLIC_API_GPX_RATE_LIMIT: z.coerce.number().int().min(1).default(20),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
  })
  .superRefine((c, ctx) => {
    if (!c.SUPERADMIN_EMAIL !== !c.SUPERADMIN_PASSWORD) {
      const missing = c.SUPERADMIN_EMAIL ? 'SUPERADMIN_PASSWORD' : 'SUPERADMIN_EMAIL';
      ctx.addIssue({
        code: 'custom',
        path: [missing],
        message: 'must be set with its counterpart',
      });
    }
    const slackLogin = [c.SLACK_CLIENT_ID, c.SLACK_CLIENT_SECRET, c.SLACK_TEAM_ID];
    if (slackLogin.some(Boolean) && !slackLogin.every(Boolean)) {
      for (const [key, value] of [
        ['SLACK_CLIENT_ID', c.SLACK_CLIENT_ID],
        ['SLACK_CLIENT_SECRET', c.SLACK_CLIENT_SECRET],
        ['SLACK_TEAM_ID', c.SLACK_TEAM_ID],
      ] as const) {
        if (!value)
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: 'must be set with the other SLACK_* sign-in variables',
          });
      }
    }
    if (c.NODE_ENV !== 'production') return;
    for (const key of ['BETTER_AUTH_SECRET', 'BETTER_AUTH_URL'] as const) {
      if (!c[key]) ctx.addIssue({ code: 'custom', path: [key], message: 'required in production' });
    }
  })
  .transform((c) => ({
    ...c,
    AUTH_DATABASE_PATH:
      c.AUTH_DATABASE_PATH ??
      (c.DATABASE_PATH === ':memory:' ? ':memory:' : join(dirname(c.DATABASE_PATH), 'auth.db')),
    GPX_CHECK_CRON: c.GPX_CHECK_CRON ?? '*/10 * * * *',
    SLACK_SEND_CRON: c.SLACK_SEND_CRON ?? '* * * * *',
    SLACK_ALLOW_PUBLIC_CHANNELS: c.SLACK_ALLOW_PUBLIC_CHANNELS === 'true',
    SLACK_MAPPERS_CHANNEL: (c.SLACK_MAPPERS_CHANNEL ?? 'mappeurs').replace(/^#/, ''),
    BETTER_AUTH_SECRET: c.BETTER_AUTH_SECRET ?? DEV_AUTH_SECRET,
    BETTER_AUTH_URL: c.BETTER_AUTH_URL ?? DEV_AUTH_URL,
  }));

export type Config = z.infer<typeof schema>;

/** Validates the environment at startup; reports keys and reasons, never the values received. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    // Zod messages never contain the received value
    const problems = parsed.error.issues
      .map((i) => `${i.path.join('.')} (${i.message})`)
      .join(', ');
    throw new Error(`Invalid configuration: ${problems}`);
  }
  return parsed.data;
}
