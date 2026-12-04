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
     * When the check of the upcoming planning's GPX files runs (cron expression, Europe/Paris).
     * `off` disables it. Default: every 10 minutes.
     */
    GPX_CHECK_CRON: optional(
      z.string().refine((v) => v === 'off' || cron.validate(v), 'not a valid cron expression'),
    ),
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
