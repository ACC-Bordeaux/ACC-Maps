import { dirname, join } from 'node:path';
import { z } from 'zod';

/** Valeurs de repli hors production uniquement : jamais utilisées en production (la configuration est alors refusée). */
const DEV_AUTH_SECRET = 'dev-only-insecure-secret-do-not-use-in-production';
const DEV_AUTH_URL = 'http://localhost:3000';

/** Une variable vide (`FOO=` ou `${FOO:-}` dans un compose) compte comme absente. */
const optional = <T extends z.ZodType>(s: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), s.optional());

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    HOST: z.string().default('0.0.0.0'),
    /** Base de l'application (parcours). */
    DATABASE_PATH: z.string().min(1).default('./data/accmaps.db'),
    /** Base d'authentification (comptes, sessions), distincte et jamais versionnée. Défaut : auth.db à côté de DATABASE_PATH. */
    AUTH_DATABASE_PATH: optional(z.string().min(1)),
    GPX_DIR: z.string().min(1).default('./data/gpx'),
    WEB_DIST: z.string().optional(),
    /** Secret de signature des sessions (≥ 32 caractères). Obligatoire en production. */
    BETTER_AUTH_SECRET: optional(z.string().min(32, 'au moins 32 caractères')),
    /** URL publique de l'app, sert à valider l'origine des requêtes. Obligatoire en production. */
    BETTER_AUTH_URL: optional(z.url()),
    /** Origines autorisées en plus de BETTER_AUTH_URL, séparées par des virgules (front Vite en dev). */
    TRUSTED_ORIGINS: z
      .string()
      .default('http://localhost:5173')
      .transform((v) =>
        v
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean),
      ),
    /** Super admin créé au démarrage s'il n'existe pas : e-mail et mot de passe vont ensemble. */
    SUPERADMIN_EMAIL: optional(z.email()),
    SUPERADMIN_PASSWORD: optional(z.string().min(12, 'au moins 12 caractères')),
    SUPERADMIN_NAME: z.string().trim().min(1).default('Super admin'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
  })
  .superRefine((c, ctx) => {
    if (!c.SUPERADMIN_EMAIL !== !c.SUPERADMIN_PASSWORD) {
      const missing = c.SUPERADMIN_EMAIL ? 'SUPERADMIN_PASSWORD' : 'SUPERADMIN_EMAIL';
      ctx.addIssue({ code: 'custom', path: [missing], message: 'à définir avec son pendant' });
    }
    if (c.NODE_ENV !== 'production') return;
    for (const key of ['BETTER_AUTH_SECRET', 'BETTER_AUTH_URL'] as const) {
      if (!c[key])
        ctx.addIssue({ code: 'custom', path: [key], message: 'obligatoire en production' });
    }
  })
  .transform((c) => ({
    ...c,
    AUTH_DATABASE_PATH:
      c.AUTH_DATABASE_PATH ??
      (c.DATABASE_PATH === ':memory:' ? ':memory:' : join(dirname(c.DATABASE_PATH), 'auth.db')),
    BETTER_AUTH_SECRET: c.BETTER_AUTH_SECRET ?? DEV_AUTH_SECRET,
    BETTER_AUTH_URL: c.BETTER_AUTH_URL ?? DEV_AUTH_URL,
  }));

export type Config = z.infer<typeof schema>;

/** Valide l'environnement au démarrage ; n'affiche jamais les valeurs, seulement les clés en erreur. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    // Clé + motif, jamais la valeur reçue (les messages de Zod n'en contiennent pas)
    const problems = parsed.error.issues
      .map((i) => `${i.path.join('.')} (${i.message})`)
      .join(', ');
    throw new Error(`Configuration invalide : ${problems}`);
  }
  return parsed.data;
}
